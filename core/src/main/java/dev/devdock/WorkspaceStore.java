package dev.devdock;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import javax.sql.DataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class WorkspaceStore {
    public record Service(String name, String directory, String command, Integer port,
                          List<String> dependencies, Map<String,String> environment) {
        public Service {
            environment = environment == null ? Map.of() : Map.copyOf(environment);
        }
        public Service(String name, String directory, String command, Integer port, List<String> dependencies) {
            this(name, directory, command, port, dependencies, Map.of());
        }
    }
    public record Check(String id, String name, String service, String type, String target, boolean blocking, List<String> tasks) {
        public Check { tasks = tasks == null ? List.of() : List.copyOf(tasks); }
    }
    public record Task(String id, String name, String command, String directory, Map<String,String> environment,
                       int timeout, int successCode, List<String> checks) {
        public Task {
            environment = environment == null ? Map.of() : Map.copyOf(environment);
            checks = checks == null ? List.of() : List.copyOf(checks);
        }
    }
    public record Workspace(String root, String name, String note, List<Service> services, List<Check> checks, List<Task> tasks) {
        public Workspace {
            checks = checks == null ? List.of() : List.copyOf(checks);
            tasks = tasks == null ? List.of() : List.copyOf(tasks);
        }
        public Workspace(String root, String name, String note, List<Service> services) {
            this(root, name, note, services, List.of(), List.of());
        }
    }

    private final JdbcTemplate db;
    private final TransactionTemplate tx;

    public WorkspaceStore(DataSource source) {
        db = new JdbcTemplate(source);
        tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        db.execute("CREATE TABLE IF NOT EXISTS preparation(root TEXT PRIMARY KEY, config TEXT NOT NULL)");
        db.execute("CREATE TABLE IF NOT EXISTS run_history(id INTEGER PRIMARY KEY, root TEXT, service TEXT, pid INTEGER, started INTEGER, finished INTEGER, state TEXT, exit_code INTEGER)");
        db.execute("CREATE TABLE IF NOT EXISTS environment(root TEXT, service TEXT, key TEXT, value TEXT, PRIMARY KEY(root,service,key))");
        db.execute("CREATE TABLE IF NOT EXISTS workspace(root TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL, recent INTEGER)");
        db.execute("CREATE TABLE IF NOT EXISTS service(root TEXT, name TEXT, directory TEXT, command TEXT, port INTEGER, PRIMARY KEY(root,name))");
        db.execute("CREATE TABLE IF NOT EXISTS dependency(root TEXT, service TEXT, target TEXT, PRIMARY KEY(root,service,target))");
    }

    public void save(Workspace workspace) throws IOException {
        Path root = Path.of(workspace.root()).toRealPath();
        if (!root.isAbsolute() || !Files.isDirectory(root) || workspace.name().isBlank())
            throw new IllegalArgumentException("Invalid workspace");
        Map<String, Service> services = new HashMap<>();
        for (Service service : workspace.services()) {
            Path directory = Path.of(service.directory());
            for (String key : service.environment().keySet())
                if (!key.matches("[A-Za-z_][A-Za-z_0-9]*")) throw new IllegalArgumentException("Invalid variable: " + key);
            if (service.name().isBlank() || service.name().startsWith("@task/") || service.command().isBlank()
                    || services.put(service.name(), service) != null
                    || directory.isAbsolute() || !Files.isDirectory(root.resolve(directory))
                    || !root.resolve(directory).toRealPath().startsWith(root)
                    || service.port() != null && (service.port() < 1 || service.port() > 65535))
                throw new IllegalArgumentException("Invalid service: " + service.name());
        }
        Preparation.validate(workspace);
        String config = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(workspace);
        Set<String> visited = new HashSet<>();
        for (String name : services.keySet()) visit(name, services, visited, new HashSet<>());
        String key = root.toString();
        tx.executeWithoutResult(status -> {
            db.update("INSERT INTO workspace VALUES(?,?,?,?) ON CONFLICT(root) DO UPDATE SET name=excluded.name,note=excluded.note,recent=excluded.recent",
                    key, workspace.name(), workspace.note(), System.currentTimeMillis());
            db.update("INSERT INTO preparation VALUES(?,?) ON CONFLICT(root) DO UPDATE SET config=excluded.config", key, config);
            db.update("DELETE FROM dependency WHERE root=?", key);
            db.update("DELETE FROM environment WHERE root=?", key);
            db.update("DELETE FROM service WHERE root=?", key);
            for (Service service : workspace.services()) {
                db.update("INSERT INTO service VALUES(?,?,?,?,?)", key, service.name(),
                        service.directory(), service.command(), service.port());
                for (String target : service.dependencies())
                    db.update("INSERT INTO dependency VALUES(?,?,?)", key, service.name(), target);
                service.environment().forEach((variable, value) ->
                    db.update("INSERT INTO environment VALUES(?,?,?,?)", key, service.name(), variable, value));
            }
        });
    }

    private static void visit(String name, Map<String, Service> services, Set<String> visited, Set<String> stack) {
        if (visited.contains(name)) return;
        if (!services.containsKey(name)) throw new IllegalArgumentException("Missing dependency: " + name);
        if (!stack.add(name)) throw new IllegalArgumentException("Dependency cycle: " + name);
        for (String dependency : services.get(name).dependencies()) visit(dependency, services, visited, stack);
        stack.remove(name);
        visited.add(name);
    }

    public void recordRun(String root, String service, long pid, long started, String state, Integer exit) {
        db.update("INSERT INTO run_history(root,service,pid,started,finished,state,exit_code) VALUES(?,?,?,?,?,?,?)",
            root,service,pid,started,System.currentTimeMillis(),state,exit);
    }

    public void select(String root) {
        db.update("UPDATE workspace SET recent=? WHERE root=?", System.currentTimeMillis(), root);
    }

    public List<Workspace> list() {
        return tx.execute(status -> db.query("SELECT * FROM workspace ORDER BY recent DESC, root", (row, index) -> {
            String root = row.getString("root");
            List<Service> services = db.query("SELECT * FROM service WHERE root=? ORDER BY rowid", (item, i) -> {
                String name = item.getString("name");
                Map<String,String> variables = new TreeMap<>();
                db.query("SELECT key,value FROM environment WHERE root=? AND service=?",
                    entry -> { variables.put(entry.getString(1), entry.getString(2)); }, root, name);
                return new Service(name, item.getString("directory"), item.getString("command"),
                        item.getObject("port") == null ? null : item.getInt("port"),
                        db.queryForList("SELECT target FROM dependency WHERE root=? AND service=? ORDER BY rowid",
                                String.class, root, name), variables);
            }, root);
            var configs = db.queryForList("SELECT config FROM preparation WHERE root=?", String.class, root);
            if (configs.isEmpty()) return new Workspace(root, row.getString("name"), row.getString("note"), services);
            try {
                var saved = new com.fasterxml.jackson.databind.ObjectMapper().readValue(configs.get(0), Workspace.class);
                return new Workspace(root, row.getString("name"), row.getString("note"), services, saved.checks(), saved.tasks());
            } catch (IOException error) { throw new IllegalStateException("Invalid preparation configuration", error); }
        }));
    }
}
