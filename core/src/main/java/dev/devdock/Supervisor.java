package dev.devdock;

import dev.devdock.WorkspaceStore.*;
import java.io.*;
import java.net.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import static java.nio.charset.StandardCharsets.UTF_8;

final class Supervisor implements AutoCloseable {
    record Entry(long id, long time, String service, String stream, String text) {}
    record Status(String state, Long pid, Integer exit, String reason) {}
    record Frame(Map<String,Status> states, List<Entry> logs, boolean gap, long cursor, Map<String,Preparation.Result> checks) {}
    private static final boolean WINDOWS = File.separatorChar == '\\';
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private final ExecutorService readers = Executors.newCachedThreadPool();
    private final Map<String,Group> groups = new HashMap<>();

    private final WorkspaceStore history;
    Supervisor(WorkspaceStore history) {
        this.history = history;
        timer.scheduleWithFixedDelay(this::tick, 0, 150, TimeUnit.MILLISECONDS);
    }

    private static final class Job {
        String state = "idle", reason = "";
        Integer exit;
        Process process;
        long deadline;
        long started, pid;
        Task task;
        Workspace workspace;
        final Set<ProcessHandle> children = new HashSet<>();
        boolean active() { return process != null || state.equals("waiting"); }
    }

    private final class Group {
        final String root;
        Group(String root) { this.root = root; }
        Workspace configuration;

        void record(String name, Job job) {
            if (job.pid == 0) return;
            try {
                history.recordRun(root,name,job.pid,job.started,job.state,job.exit);
            } catch (RuntimeException error) {
                log(name,"system","Could not write run history");
            }
            job.pid = 0;
        }
        final Map<String,Job> jobs = new LinkedHashMap<>();
        final Map<String,Service> services = new LinkedHashMap<>();
        final Deque<Entry> logs = new ArrayDeque<>();
        Map<String,Preparation.Result> checks = new LinkedHashMap<>();
        long sequence;
        int characters;

        void order(Service service, Map<String,Service> all) {
            if (services.containsKey(service.name())) return;
            for (String name : service.dependencies()) order(all.get(name), all);
            services.put(service.name(), service);
            jobs.put(service.name(), new Job());
        }

        synchronized void log(String name, String stream, String text) {
            logs.addLast(new Entry(++sequence, System.currentTimeMillis(), name, stream, text));
            characters += text.length();
            while (logs.size() > 3000 || characters > 1_000_000)
                characters -= logs.removeFirst().text().length();
        }

        void queue(String name) {
            Job job = jobs.get(name);
            if (job.active()) return;
            for (String dep : services.get(name).dependencies()) queue(dep);
            job.state = "waiting";
            job.exit = null;
            job.reason = "";
        }

        void stop(String target) {
            var names = new ArrayList<>(services.keySet());
            Collections.reverse(names);
            for (String name : names) {
                Job job = jobs.get(name);
                if ((!target.isEmpty() && !name.equals(target)) || !job.active()) continue;
                terminate(job);
                job.state = "stopped";
                record(name,job);
                log(name, "system", "Stopped");
                recheck(this, job);
            }
        }
    }

    synchronized void checkEdit(Workspace workspace) {
        Group group = groups.get(workspace.root());
        if (group == null) return;
        if (group.configuration != null && (!group.configuration.checks().equals(workspace.checks())
                || !group.configuration.tasks().equals(workspace.tasks()))) {
            if (group.jobs.values().stream().anyMatch(Job::active))
                throw new IllegalArgumentException("Stop services and tasks before editing preparation configuration");
            group.checks.clear();
        }
        if (group.configuration != null && !group.configuration.services().equals(workspace.services())) {
            if (group.jobs.values().stream().anyMatch(Job::active))
                throw new IllegalArgumentException("Stop services before editing configuration");
            group.services.clear();
            group.jobs.clear();
            group.checks.clear();
        }
    }

    synchronized void control(Workspace workspace, String action, String name) {
        Group group = groups.computeIfAbsent(workspace.root(), Group::new);
        group.configuration = workspace;
        Map<String,Service> all = new LinkedHashMap<>();
        workspace.services().forEach(s -> all.put(s.name(),s));
        if (!name.isEmpty() && !all.containsKey(name)) throw new IllegalArgumentException("Unknown service");
        if (!action.equals("stop")) {
            if (group.jobs.values().stream().anyMatch(j -> j.task != null && j.active()))
                throw new IllegalArgumentException("Wait for preparation tasks to finish");
            Set<String> targets = new LinkedHashSet<>();
            if (name.isEmpty()) targets.addAll(all.keySet());
            else collectDependencies(name, all, targets);
            group.checks = Preparation.inspect(workspace);
            var blocked = new ArrayList<String>();
            for (Check check : workspace.checks()) {
                if (!targets.contains(check.service()) || group.checks.get(check.id()).state().equals("passed")) continue;
                group.log(check.service(), "system", (check.blocking() ? "Blocked: " : "Warning: ") + check.name() + " — " + group.checks.get(check.id()).reason());
                if (check.blocking()) blocked.add(check.name());
            }
            if (!blocked.isEmpty()) throw new IllegalArgumentException("Environment checks failed: " + String.join(", ", blocked));
        }
        for (Service service : all.values()) group.order(service,all);
        if (!action.equals("start")) group.stop(name);
        if (!action.equals("stop")) {
            if (name.isEmpty()) all.keySet().forEach(group::queue);
            else group.queue(name);
        }
    }

    synchronized Frame frame(String root, long after) {
        Group group = groups.get(root);
        if (group == null) return new Frame(Map.of(),List.of(),after != 0,0,Map.of());
        var states = new LinkedHashMap<String,Status>();
        group.jobs.forEach((key,j) -> states.put(key,new Status(j.state,
                j.process == null ? null : j.process.pid(),j.exit,j.reason)));
        synchronized (group) {
            boolean gap = after > group.sequence || (!group.logs.isEmpty() && after < group.logs.getFirst().id()-1);
            var entries = group.logs.stream().filter(e -> gap || e.id()>after).limit(300).toList();
            return new Frame(states,entries,gap,entries.isEmpty()?group.sequence:entries.get(entries.size()-1).id(), Map.copyOf(group.checks));
        }
    }

    private static void collectDependencies(String name, Map<String,Service> services, Set<String> targets) {
        if (!targets.add(name)) return;
        for (String dependency : services.get(name).dependencies()) collectDependencies(dependency, services, targets);
    }

    synchronized Map<String,Preparation.Result> inspect(Workspace workspace) {
        var group = groups.computeIfAbsent(workspace.root(), Group::new);
        group.configuration = workspace;
        group.checks = Preparation.inspect(workspace);
        return Map.copyOf(group.checks);
    }

    synchronized void prepare(Workspace workspace, String id, boolean cancel) {
        Task task = workspace.tasks().stream().filter(t -> t.id().equals(id)).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("Unknown preparation task"));
        Group group = groups.computeIfAbsent(workspace.root(), Group::new);
        group.configuration = workspace;
        String key = "@task/" + id;
        if (cancel) { group.stop(key); return; }
        Job existing = group.jobs.get(key);
        if (existing != null && existing.active()) return;
        if (group.jobs.values().stream().anyMatch(Job::active))
            throw new IllegalArgumentException("Stop running services and tasks before preparation");
        group.services.put(key, new Service(key, task.directory(), task.command(), null, List.of(), task.environment()));
        Job job = new Job();
        job.task = task;
        job.workspace = workspace;
        job.state = "waiting";
        group.jobs.put(key, job);
        group.log(key, "system", task.name() + " · " + task.directory() + " · " + task.command());
    }

    private synchronized void tick() {
        groups.forEach((root,g) -> g.services.forEach((name,s) -> {
            Job job = g.jobs.get(name);
            try {
                advance(root,g,s,job);
            } catch (Exception e) {
                job.state = "failed";
                job.reason = e.toString();
                g.log(name,"system",job.reason);
                try { terminate(job); } catch (IllegalStateException stopError) {
                    job.reason = stopError.getMessage();
                }
                g.record(name,job);
                recheck(g,job);
            }
        }));
    }

    private void advance(String root, Group g, Service service, Job job) throws IOException {
        String name = service.name();
        if (job.state.equals("waiting")) {
            for (String dep : service.dependencies()) {
                Job dependency = g.jobs.get(dep);
                if (!dependency.active()) {
                    job.state = "blocked";
                    job.reason = "Dependency unavailable: " + dep;
                    g.log(name,"system",job.reason);
                    return;
                }
                if (!dependency.state.equals("running")) return;
            }
            if (service.port()!=null && listening(service.port())) {
                fail(g,name,job,"Port already in use: " + service.port());
                return;
            }
            Path base = Path.of(root).toRealPath();
            Path cwd = base.resolve(service.directory()).toRealPath();
            if (!cwd.startsWith(base)) throw new IOException("Invalid working directory");
            ProcessBuilder builder = WINDOWS
                ? new ProcessBuilder(System.getenv("SystemRoot")+"\\System32\\cmd.exe","/d","/v:off","/c","%RUNNEST_COMMAND%")
                : new ProcessBuilder("/bin/sh","-c",service.command());
            builder.directory(cwd.toFile());
            builder.environment().putAll(service.environment());
            if (WINDOWS) builder.environment().put("RUNNEST_COMMAND","chcp 65001 >nul && " + service.command());
            builder.environment().putIfAbsent("PYTHONIOENCODING", "utf-8");
            builder.environment().putIfAbsent("PYTHONUTF8", "1");
            // Java 17 on Windows can still encode redirected stdout with the system code page.
            // Keep existing user options and append explicit stream encodings.
            builder.environment().merge("JAVA_TOOL_OPTIONS", "-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8", (existing, added) -> existing + " " + added);
            job.process = builder.start();
            job.started = System.currentTimeMillis();
            job.pid = job.process.pid();
            job.process.getOutputStream().close();
            job.deadline = System.nanoTime()+TimeUnit.SECONDS.toNanos(job.task == null ? 60 : job.task.timeout());
            job.state = "starting";
            g.log(name,"system","Started PID " + job.process.pid());
            drain(g,name,"stdout",job.process.getInputStream());
            drain(g,name,"stderr",job.process.getErrorStream());
        }
        Process p = job.process;
        if (p == null || job.state.equals("failed")) return;
        if (!p.isAlive()) {
            job.exit = p.exitValue();
            if (job.exit == (job.task == null ? 0 : job.task.successCode()) && service.port()==null) {
                terminate(job);
                job.state="completed";
                g.record(name,job);
                g.log(name,"system","Completed (exit " + job.exit + ")");
                recheck(g, job);
                return;
            }
            fail(g,name,job,"Exited with code " + job.exit);
            return;
        }
        job.children.removeIf(h -> !h.isAlive());
        p.descendants().forEach(job.children::add);
        if (job.task != null && System.nanoTime() > job.deadline) {
            fail(g,name,job,"Preparation task timed out");
            return;
        }
        if (!job.state.equals("starting")) return;
        if (service.port()==null || listening(service.port())) {
            job.state = "running";
            g.log(name,"system","Ready");
        } else if (System.nanoTime()>job.deadline) fail(g,name,job,"Port readiness timeout");
    }

    private static boolean listening(int port) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1",port),60);
            return true;
        } catch (IOException e) { return false; }
    }

    private static void fail(Group group,String name,Job job,String reason) {
        terminate(job);
        job.state = "failed";
        group.record(name,job);
        job.reason = reason;
        group.log(name,"system",reason);
        recheck(group,job);
    }

    private static void recheck(Group group, Job job) {
        if (job.task == null) return;
        Set<String> ids = new HashSet<>(job.task.checks());
        job.workspace.checks().stream().filter(c -> c.tasks().contains(job.task.id())).forEach(c -> ids.add(c.id()));
        Preparation.inspect(job.workspace).forEach((id, result) -> {
            if (ids.contains(id)) group.checks.put(id, result);
        });
    }

    private static void terminate(Job job) {
        if (job.process == null) return;
        Process process = job.process;
        process.descendants().forEach(job.children::add);
        job.children.forEach(ProcessHandle::destroy);
        if (process.isAlive()) process.destroy();
        try { process.waitFor(500,TimeUnit.MILLISECONDS); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        job.children.stream().filter(ProcessHandle::isAlive).forEach(ProcessHandle::destroyForcibly);
        if (process.isAlive()) process.destroyForcibly();
        try {
            process.waitFor(1,TimeUnit.SECONDS);
            CompletableFuture.allOf(job.children.stream().filter(ProcessHandle::isAlive)
                .map(ProcessHandle::onExit).toArray(CompletableFuture[]::new)).get(1,TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException | TimeoutException ignored) {
            // Retain live handles below if the OS has not released them yet.
        }
        if (process.isAlive() || job.children.stream().anyMatch(ProcessHandle::isAlive))
            throw new IllegalStateException("Process tree still running");
        job.children.clear();
        job.process = null;
    }

    private void drain(Group group,String name,String stream,InputStream pipe) {
        readers.execute(() -> {
            try (Reader reader = new BufferedReader(new InputStreamReader(pipe,UTF_8))) {
                StringBuilder line = new StringBuilder();
                for (int c; (c=reader.read())!=-1;) {
                    if (c!='\r' && c!='\n') line.append((char)c);
                    if ((c=='\r' || c=='\n' || line.length()>=4096) && !line.isEmpty()) {
                        group.log(name,stream,cleanTerminalOutput(line.toString()));
                        line.setLength(0);
                    }
                }
                if (!line.isEmpty()) group.log(name,stream,cleanTerminalOutput(line.toString()));
            } catch (IOException ignored) { /* pipe closed on stop */ }
        });
    }

    static String cleanTerminalOutput(String text) {
        return text.replaceAll("\\u001B\\][^\\u0007\\u001B]*(?:\\u0007|\\u001B\\\\)", "")
                .replaceAll("\\u001B\\[[0-?]*[ -/]*[@-~]", "")
                .replaceAll("\\u001B[()][0-2AB]", "");
    }

    public synchronized void close() {
        timer.shutdownNow();
        groups.values().forEach(g -> g.stop(""));
        readers.shutdownNow();
    }
}
