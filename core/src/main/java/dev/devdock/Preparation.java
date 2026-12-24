package dev.devdock;

import dev.devdock.WorkspaceStore.*;
import java.io.File;
import java.nio.file.*;
import java.util.*;

final class Preparation {
    record Result(String state, String reason) {}

    static void validate(Workspace workspace) throws java.io.IOException {
        Set<String> checks = new HashSet<>(), tasks = new HashSet<>();
        Path root = Path.of(workspace.root()).toRealPath();
        for (Task task : workspace.tasks()) {
            if (task.id().isBlank() || !tasks.add(task.id()) || task.name().isBlank() || task.command().isBlank()
                    || task.timeout() < 1 || task.timeout() > 86400)
                throw new IllegalArgumentException("Invalid preparation task");
            Path directory = Path.of(task.directory());
            if (directory.isAbsolute() || !Files.isDirectory(root.resolve(directory))
                    || !root.resolve(directory).toRealPath().startsWith(root))
                throw new IllegalArgumentException("Invalid task directory");
            for (String key : task.environment().keySet())
                if (!key.matches("[A-Za-z_][A-Za-z_0-9]*")) throw new IllegalArgumentException("Invalid variable: " + key);
        }
        for (Check check : workspace.checks()) {
            if (check.id().isBlank() || !checks.add(check.id()) || check.name().isBlank() || check.target().isBlank()
                    || !Set.of("file", "directory", "command").contains(check.type())
                    || workspace.services().stream().noneMatch(s -> s.name().equals(check.service()))
                    || !tasks.containsAll(check.tasks()))
                throw new IllegalArgumentException("Invalid environment check");
            if (!check.type().equals("command") && (Path.of(check.target()).isAbsolute()
                    || !root.resolve(check.target()).normalize().startsWith(root)))
                throw new IllegalArgumentException("Check path must stay inside workspace");
        }
        for (Task task : workspace.tasks())
            if (!checks.containsAll(task.checks())) throw new IllegalArgumentException("Unknown task check");
    }

    static Map<String,Result> inspect(Workspace workspace) {
        Map<String,Result> results = new LinkedHashMap<>();
        for (Check check : workspace.checks()) {
            try {
                boolean found;
                if (check.type().equals("command")) found = commandAvailable(workspace.root(), check.target());
                else {
                    Path root = Path.of(workspace.root()).toRealPath();
                    Path path = root.resolve(check.target()).normalize();
                    if (!path.startsWith(root)) throw new IllegalArgumentException("Path outside workspace");
                    if (!Files.exists(path)) found = false;
                    else {
                        if (!path.toRealPath().startsWith(root)) throw new IllegalArgumentException("Path outside workspace");
                        found = check.type().equals("file") ? Files.isRegularFile(path) : Files.isDirectory(path);
                    }
                }
                String reason = found ? check.target() : switch (check.type()) {
                    case "file" -> "Expected file is missing or is not a file: " + check.target();
                    case "directory" -> "Expected directory is missing or is not a directory: " + check.target();
                    default -> "Executable not found: " + check.target();
                };
                results.put(check.id(), new Result(found ? "passed" : "failed", reason));
            } catch (Exception error) {
                results.put(check.id(), new Result("unknown", error.toString()));
            }
        }
        return results;
    }

    private static boolean commandAvailable(String root, String target) {
        if (target.contains("/") || target.contains("\\") || Path.of(target).isAbsolute())
            return executable(Path.of(root).resolve(target));
        String path = System.getenv("PATH");
        if (path == null) return false;
        for (String folder : path.split(java.util.regex.Pattern.quote(File.pathSeparator))) {
            if (folder.isBlank()) continue;
            Path candidate = Path.of(folder.replace("\"", "")).resolve(target);
            if (executable(candidate)) return true;
            if (File.separatorChar == '\\')
                for (String extension : System.getenv().getOrDefault("PATHEXT", ".COM;.EXE;.BAT;.CMD").split(";"))
                    if (executable(Path.of(candidate + extension))) return true;
        }
        return false;
    }

    private static boolean executable(Path path) {
        return Files.isRegularFile(path) && (File.separatorChar == '\\' || Files.isExecutable(path));
    }
}
