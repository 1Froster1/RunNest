package dev.devdock;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class DiscoveryTest {
    @Test void detectsServicesWithoutExecutingScripts(@TempDir Path root) throws Exception {
        Files.createDirectories(root.resolve("ai/app"));
        Files.writeString(root.resolve("ai/app/main.py"),"app = FastAPI()");
        Files.writeString(root.resolve("ai/app/config.py"),"app_port: int = 8022");
        Files.createDirectory(root.resolve("ui"));
        Files.writeString(root.resolve("ui/package.json"),"{\"scripts\":{\"dev\":\"vite\"}}");
        Files.createFile(root.resolve("ui/pnpm-lock.yaml"));
        Files.writeString(root.resolve("docker-compose.yml"),"services:\n  redis:\n    image: redis\nvolumes:\n  private:\n");
        var result=new Discovery(root.toString()).scan();
        assertEquals(2,result.candidates().size());
        assertEquals(8022,result.candidates().get(0).service().port());
        assertTrue(result.candidates().get(1).service().command().startsWith("pnpm dev"));
        assertEquals(java.util.List.of("redis"),result.compose());
    }
}
