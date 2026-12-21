package dev.devdock;

import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import dev.devdock.WorkspaceStore.*;
import static org.junit.jupiter.api.Assertions.*;

class WorkspaceStoreTest {
    @TempDir Path root;

    WorkspaceStore open() {
        return new WorkspaceStore(new DriverManagerDataSource("jdbc:sqlite:" + root.resolve("test.db")));
    }

    Workspace project(Service... services) throws Exception {
        return new Workspace(root.toRealPath().toString(), "演示", "继续调试", List.of(services));
    }

    @Test void reopenAndEdit() throws Exception {
        var api = new Service("api", ".", "java -version", 8080, List.of());
        var web = new Service("web", ".", "npm run dev", null, List.of("api"));
        open().save(project(api, web));
        assertEquals(List.of(project(api, web)), open().list());
        open().save(project(api));
        assertEquals(List.of(project(api)), open().list());
    }

    @Test void rejectInvalidGraphWithoutLosingPreviousData() throws Exception {
        var store = open();
        store.save(project());
        var a = new Service("a", ".", "a", null, List.of("b"));
        var b = new Service("b", ".", "b", null, List.of("a"));
        assertThrows(IllegalArgumentException.class, () -> store.save(project(a, b)));
        assertThrows(IllegalArgumentException.class, () -> store.save(project(a)));
        assertThrows(IllegalArgumentException.class, () -> store.save(project(a, a)));
        assertEquals(List.of(project()), store.list());
    }

    @Test void rejectParentDirectory() {
        var outside = new Service("outside", "..", "test", null, List.of());
        assertThrows(IllegalArgumentException.class, () -> open().save(project(outside)));
    }
}
