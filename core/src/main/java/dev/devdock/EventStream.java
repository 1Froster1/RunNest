package dev.devdock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import static java.nio.charset.StandardCharsets.UTF_8;

final class EventStream implements AutoCloseable {
    private final HttpServer server;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private final String token = UUID.randomUUID().toString();
    private final ObjectMapper json = new ObjectMapper();

    EventStream(Supervisor supervisor) throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),8);
        server.setExecutor(workers);
        server.createContext("/events", exchange -> {
            try (exchange) {
                String origin = exchange.getRequestHeaders().getFirst("Origin");
                if (origin == null || !Set.of("http://localhost:1420","http://tauri.localhost","https://tauri.localhost","tauri://localhost").contains(origin)) {
                    exchange.sendResponseHeaders(403,-1);
                    return;
                }
                Headers headers = exchange.getResponseHeaders();
                headers.set("Access-Control-Allow-Origin",origin);
                headers.set("Access-Control-Allow-Headers","Authorization, X-Workspace, X-Cursor");
                headers.set("Access-Control-Allow-Methods","GET, OPTIONS");
                if ("OPTIONS".equals(exchange.getRequestMethod())) {
                    exchange.sendResponseHeaders(204,-1);
                    return;
                }
                if (!("Bearer "+token).equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
                    exchange.sendResponseHeaders(401,-1);
                    return;
                }
                String root = URLDecoder.decode(exchange.getRequestHeaders().getFirst("X-Workspace"),UTF_8);
                long cursor = Long.parseLong(exchange.getRequestHeaders().getFirst("X-Cursor"));
                headers.set("Content-Type","text/event-stream; charset=utf-8");
                headers.set("Cache-Control","no-store");
                exchange.sendResponseHeaders(200,0);
                var output = exchange.getResponseBody();
                while (!Thread.currentThread().isInterrupted()) {
                    var frame = supervisor.frame(root,cursor);
                    cursor = frame.cursor();
                    output.write(("id: "+cursor+"\ndata: "+json.writeValueAsString(frame)+"\n\n").getBytes(UTF_8));
                    output.flush();
                    Thread.sleep(frame.logs().size()==300 ? 30 : 350);
                }
            } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        });
        server.start();
    }

    Map<String,Object> endpoint() { return Map.of("port",server.getAddress().getPort(),"token",token); }
    public void close() { server.stop(0); workers.shutdownNow(); }
}
