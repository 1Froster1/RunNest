package dev.devdock;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.*;
import java.nio.file.*;
import java.util.Map;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import static java.nio.charset.StandardCharsets.UTF_8;

@SpringBootApplication
public class RunNest {
    public static void main(String[] args) throws IOException {
        Path folder = Files.createDirectories(Path.of(args[0]));
        SpringApplication app = new SpringApplication(RunNest.class);
        app.setBannerMode(Banner.Mode.OFF);
        app.setDefaultProperties(Map.of(
            "spring.datasource.url", "jdbc:sqlite:" + folder.resolve("runnest.db"),
            "spring.datasource.hikari.maximum-pool-size", "1",
            "logging.level.root", "OFF"));
        try (var context = app.run();
             var supervisor = new Supervisor(context.getBean(WorkspaceStore.class));
             var events = new EventStream(supervisor);
             var input = new BufferedReader(new InputStreamReader(System.in, UTF_8));
             var output = new PrintWriter(System.out, true, UTF_8)) {
            var store = context.getBean(WorkspaceStore.class);
            var json = new ObjectMapper();
            String line;
            while ((line = input.readLine()) != null) {
                try {
                    var request = json.readTree(line);
                    switch (request.path("action").asText()) {
                        case "list" -> {}
                        case "discover" -> {
                            output.println(json.writeValueAsString(new Discovery(request.required("root").asText()).scan()));
                            continue;
                        }
                        case "select" -> store.select(request.required("root").asText());
                        case "events" -> {
                            output.println(json.writeValueAsString(events.endpoint()));
                            continue;
                        }
                        case "start", "stop", "restart", "inspect", "prepare", "cancel-prepare" -> {
                            String root = request.required("root").asText();
                            var workspace = store.list().stream().filter(w -> w.root().equals(root))
                                .findFirst().orElseThrow(() -> new IllegalArgumentException("Unknown workspace"));
                            String action = request.get("action").asText();
                            if (action.equals("inspect")) {
                                output.println(json.writeValueAsString(Map.of("checks", supervisor.inspect(workspace))));
                                continue;
                            }
                            if (action.equals("prepare") || action.equals("cancel-prepare")) {
                                if (action.equals("prepare") && !request.path("confirmed").asBoolean(false))
                                    throw new IllegalArgumentException("Confirm the preparation command before execution");
                                supervisor.prepare(workspace, request.required("name").asText(), action.equals("cancel-prepare"));
                            } else supervisor.control(workspace,action,request.path("name").asText());
                            output.println("{}");
                            continue;
                        }
                        case "save" -> {
                            var project = json.treeToValue(request.required("project"), WorkspaceStore.Workspace.class);
                            supervisor.checkEdit(project);
                            store.save(project);
                        }
                        default -> throw new IllegalArgumentException("Unknown request");
                    }
                    output.println(json.writeValueAsString(Map.of("projects", store.list())));
                } catch (IllegalArgumentException e) {
                    output.println(json.writeValueAsString(Map.of("error", e.getMessage())));
                } catch (Exception e) {
                    output.println("{\"error\":\"Cannot access workspace or database\"}");
                }
            }
        }
    }
}
