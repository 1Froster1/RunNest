package dev.devdock;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.devdock.WorkspaceStore.Service;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;

final class Discovery {
    record Candidate(String kind, Service service, String prepare) {}
    record Result(List<Candidate> candidates, List<String> compose, List<String> interpreters) {}
    private static final Set<String> SKIP = Set.of("target","node_modules","dist","build","venv","out","vendor");
    private final Path root;
    private final List<Candidate> found = new ArrayList<>();
    private final Set<String> names = new HashSet<>();
    private final Set<String> python = new LinkedHashSet<>();

    Discovery(String folder) throws IOException {
        root = Path.of(folder).toRealPath();
    }

    private String read(Path file) {
        try {
            if (Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS) && file.toRealPath().startsWith(root)
                    && Files.size(file)<512000) return Files.readString(file);
        } catch (IOException ignored) { /* A missing optional file is not a scan failure. */ }
        return "";
    }

    private List<Path> children(Path folder) {
        try (var paths=Files.list(folder)) {
            return paths.filter(p -> !p.getFileName().toString().startsWith(".") && !SKIP.contains(p.getFileName().toString()))
                .filter(p -> Files.isDirectory(p,LinkOption.NOFOLLOW_LINKS)).limit(100).sorted().toList();
        } catch (IOException ignored) { return List.of(); }
    }

    private void interpreter(Path file) {
        if (Files.isRegularFile(file)) python.add(file.toString());
    }

    private static int port(String source,String regex,int fallback) {
        var match=Pattern.compile(regex).matcher(source);
        if (!match.find()) return fallback;
        int value=Integer.parseInt(match.group(1));
        return value>0 && value<=65535 ? value : fallback;
    }

    private void add(Path dir,String kind,String label,String command,int port,String prepare) {
        String name=label;
        for(int n=2; !names.add(name);n++) name=label+"-"+n;
        String relative=root.equals(dir)?".":root.relativize(dir).toString();
        found.add(new Candidate(kind,new Service(name,relative,command,port,List.of()),prepare));
    }

    private void inspect(Path dir) {
        var main=read(dir.resolve("app/main.py"));
        if (main.contains("FastAPI(")||read(dir.resolve("main.py")).contains("FastAPI(")) {
            String module=main.contains("FastAPI(")?"app.main":"main";
            int port=port(read(dir.resolve("app/config.py"))+ "\n"+main,"(?:app_port\\s*(?::\\s*int)?\\s*=\\s*|--port\\s+)(\\d{1,5})",8000);
            interpreter(dir.resolve(".venv/Scripts/python.exe"));
            interpreter(dir.resolve("venv/Scripts/python.exe"));
            add(dir,"python","AI-Service","python -m uvicorn "+module+":app --host 127.0.0.1 --port "+port,port,
                Files.exists(dir.resolve("requirements.txt"))?"python -m pip install -r requirements.txt":"");
        }
        var pkg=read(dir.resolve("package.json"));
        if (!pkg.isEmpty()) try {
            var dev=new ObjectMapper().readTree(pkg).path("scripts").path("dev").asText();
            if (dev.matches("vite(?:\\s.*)?")) {
                boolean pnpm=Files.exists(dir.resolve("pnpm-lock.yaml"));
                int port=port(dev,"--port[ =]+(\\d{1,5})",5173);
                add(dir,"vite","Web-Frontend",(pnpm?"pnpm dev":"npm run dev --")+" --host 127.0.0.1 --port "+port+" --strictPort",port,
                    Files.isDirectory(dir.resolve("node_modules"))?"":pnpm?"pnpm install --frozen-lockfile":"npm install");
            }
        } catch (IOException ignored) { /* allow manual configuration */ }
        var pom=read(dir.resolve("pom.xml"));
        if (pom.isEmpty()) return;
        var modules=new ArrayList<>(children(dir));
        modules.add(dir);
        for (Path module:modules) {
            var child=module.equals(dir)?pom:read(module.resolve("pom.xml"));
            if (!child.contains("spring-boot-maven-plugin")) continue;
            var name=module.getFileName().toString();
            if (!name.matches("[A-Za-z0-9_.-]+")) continue;
            String path=module.equals(dir)?"":name+"/";
            var config=read(module.resolve("src/main/resources/application.yml"));
            int port=port(config,"(?m)^server:\\s*\\n(?:[ \\t]+.*\\n)*?[ \\t]+port:\\s*(\\d{1,5})",8080);
            String flags=(pom.contains("<id>local</id>")?" -Plocal":"")+(path.isEmpty()?"":" -pl "+name+" -am");
            String jar=path+"target/"+name+".jar";
            if (!child.contains("<finalName>"+"$"+"{project.artifactId}</finalName>") && !Files.exists(dir.resolve(jar))) {
                add(module,"java","Java-Backend","mvn spring-boot:run",port,"");
                continue;
            }
            String env=(!root.equals(dir)&&Files.isRegularFile(root.resolve(".env")))?" --spring.config.import=optional:file:../.env[.properties]":"";
            add(dir,"java","Java-Backend","java -jar "+jar+env,port,
                Files.exists(dir.resolve(jar))?"":"mvn"+flags+" package -DskipTests");
        }
    }

    Result scan() {
        inspect(root);
        for(Path dir:children(root)) inspect(dir);
        Path home=Path.of(System.getProperty("user.home"));
        for(String base:List.of("anaconda3","miniconda3",".conda")) {
            interpreter(home.resolve(base+"/python.exe"));
            for(Path env:children(home.resolve(base+"/envs"))) interpreter(env.resolve("python.exe"));
        }
        var compose=new LinkedHashSet<String>();
        for(String file:List.of("compose.yaml","compose.yml","docker-compose.yaml","docker-compose.yml")) {
            boolean services=false;
            for(String line:read(root.resolve(file)).lines().toList()) {
                if(line.matches("^\\S.*:.*")) services=line.startsWith("services:");
                if(services && line.matches("  [\\w.-]+:\\s*")) compose.add(line.trim().replace(":",""));
            }
        }
        return new Result(found,List.copyOf(compose),List.copyOf(python));
    }
}
