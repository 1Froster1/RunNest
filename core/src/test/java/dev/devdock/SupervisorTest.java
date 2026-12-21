package dev.devdock;

import dev.devdock.WorkspaceStore.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import java.net.*;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class SupervisorTest {
    @TempDir Path directory;
    Supervisor supervisor;
    @BeforeEach void init() {
        supervisor = new Supervisor(new WorkspaceStore(new org.springframework.jdbc.datasource.DriverManagerDataSource(
            "jdbc:sqlite:"+directory.resolve("runs.db"))));
    }
    @AfterEach void stop() { supervisor.close(); }

    Supervisor.Frame waitFor(Workspace project,String name,String state) throws Exception {
        for (int i=0;i<100;i++) {
            var frame = supervisor.frame(project.root(),0);
            if (frame.states().get(name).state().equals(state)) return frame;
            Thread.sleep(100);
        }
        throw new AssertionError(supervisor.frame(project.root(),0));
    }

    @Test void lifecycle() throws Exception {
        int port;
        try (var socket=new ServerSocket(0)) {port=socket.getLocalPort();}
        var api=new Service("api",".","node -e \"console.log(process.env.MODE);console.error('warning');require('net').createServer().listen("+port+",'127.0.0.1')\"",port,List.of(),Map.of("MODE","local"));
        var web=new Service("web",".","node -e \"process.exit(7)\"",null,List.of("api"));
        var project=new Workspace(directory.toString(),"test","",List.of(web,api));
        supervisor.control(project,"start","");
        var frame=waitFor(project,"web","failed");
        assertEquals(7,frame.states().get("web").exit());
        assertTrue(frame.logs().stream().anyMatch(l->l.stream().equals("stderr") && l.text().contains("warning")));
        assertTrue(frame.logs().stream().anyMatch(l->l.text().equals("local")));
        Long pid=frame.states().get("api").pid();
        supervisor.control(project,"start","api");
        assertEquals(pid,supervisor.frame(project.root(),0).states().get("api").pid());
        supervisor.control(project,"restart","api");
        assertNotEquals(pid,waitFor(project,"api","running").states().get("api").pid());
        supervisor.control(project,"stop","");
        for (int i=0;;i++) {
            try (var socket=new ServerSocket(port,1,java.net.InetAddress.getByName("127.0.0.1"))) {
                assertTrue(socket.isBound());
                break;
            } catch (java.net.BindException e) {
                if (i>=30) throw e;
                Thread.sleep(100);
            }
        }
    }

    @Test void occupiedPortBlocksDependents() throws Exception {
        try (var socket=new ServerSocket(0)) {
            var api=new Service("api",".","echo api",socket.getLocalPort(),List.of());
            var web=new Service("web",".","echo web",null,List.of("api"));
            var project=new Workspace(directory.toString(),"test","",List.of(web,api));
            supervisor.control(project,"start","");
            assertNull(waitFor(project,"web","blocked").states().get("api").pid());
            assertFalse(socket.isClosed());
        }
    }

    @Test void capturesChineseOutput() throws Exception {
        var service = new Service("chinese", ".", "node -e \"console.log('中文日志');console.error('错误信息')\"", null, List.of());
        var project = new Workspace(directory.toString(), "test", "", List.of(service));
        supervisor.control(project, "start", "");
        waitFor(project, "chinese", "completed");
        for (int i = 0; i < 30; i++) {
            var logs = supervisor.frame(project.root(), 0).logs();
            if (logs.stream().anyMatch(l -> l.text().equals("中文日志")) && logs.stream().anyMatch(l -> l.text().equals("错误信息"))) return;
            Thread.sleep(100);
        }
        fail("Chinese stdout/stderr was not decoded correctly: " + supervisor.frame(project.root(), 0).logs());
    }

    @Test void removesAnsiSequencesWithoutChangingChinese() {
        assertEquals("中文成功 红色", Supervisor.cleanTerminalOutput("\u001b[36m中文成功\u001b[0m \u001b[31m红色\u001b[0m"));
    }

    @Test void streamRequiresTokenAndResumesAfterOverflow() throws Exception {
        var service = new Service("burst",".","node -e \"for(let i=0;i<3500;i++)console.log(i)\"",null,List.of());
        var project = new Workspace(directory.toString(),"test","",List.of(service));
        supervisor.control(project,"start","");
        waitFor(project,"burst","completed");
        var first=supervisor.frame(project.root(),0);
        assertTrue(first.gap());
        assertEquals(300,first.logs().size());
        try (var stream = new EventStream(supervisor)) {
            var endpoint=stream.endpoint();
            var uri=URI.create("http://127.0.0.1:"+endpoint.get("port")+"/events");
            var client=java.net.http.HttpClient.newHttpClient();
            var request=java.net.http.HttpRequest.newBuilder(uri)
                .timeout(java.time.Duration.ofSeconds(5))
                .header("Origin","http://localhost:1420")
                .header("X-Workspace",URLEncoder.encode(project.root(),java.nio.charset.StandardCharsets.UTF_8))
                .header("X-Cursor",Long.toString(first.cursor()));
            assertEquals(401,client.send(request.build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode());
            var response=client.send(request.header("Authorization","Bearer "+endpoint.get("token")).build(),
                    java.net.http.HttpResponse.BodyHandlers.ofLines());
            assertEquals(200,response.statusCode());
            try(var lines=response.body()) {
                var data=lines.filter(l->l.startsWith("data: ")).findFirst().orElseThrow();
                var json=new com.fasterxml.jackson.databind.ObjectMapper().readTree(data.substring(6));
                assertEquals(first.cursor()+1,json.get("logs").get(0).get("id").asLong());
            }
        }
    }
}
