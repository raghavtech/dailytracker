package com.dailytracker.dns;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.xbill.DNS.AAAARecord;
import org.xbill.DNS.ARecord;
import org.xbill.DNS.DClass;
import org.xbill.DNS.Flags;
import org.xbill.DNS.Message;
import org.xbill.DNS.Name;
import org.xbill.DNS.OPTRecord;
import org.xbill.DNS.Rcode;
import org.xbill.DNS.Record;
import org.xbill.DNS.Section;
import org.xbill.DNS.SimpleResolver;
import org.xbill.DNS.Type;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A tiny filtering DNS server: blocked queries are sinkholed (0.0.0.0 / ::),
 * everything else is forwarded to an upstream resolver. Runs on a background
 * thread; safe to start/stop at runtime.
 */
@Component
public class DnsServer {

    private static final Logger log = LoggerFactory.getLogger(DnsServer.class);

    private final DnsFilterService filter;
    private final boolean enabledAtBoot;
    private final int port;
    private final String upstream;

    private volatile DatagramSocket socket;
    private volatile Thread listener;
    private volatile boolean running;
    private volatile String lastError;
    private ExecutorService workers;
    private SimpleResolver resolver;

    public DnsServer(DnsFilterService filter,
                     @Value("${dailytracker.dns.enabled}") boolean enabled,
                     @Value("${dailytracker.dns.port}") int port,
                     @Value("${dailytracker.dns.upstream}") String upstream) {
        this.filter = filter;
        this.enabledAtBoot = enabled;
        this.port = port;
        this.upstream = upstream;
    }

    @PostConstruct
    public void init() {
        if (enabledAtBoot) {
            start();
        }
    }

    public synchronized boolean start() {
        if (running) {
            return true;
        }
        try {
            resolver = new SimpleResolver(upstream);
            resolver.setTimeout(Duration.ofSeconds(5));
            socket = new DatagramSocket(port);
            workers = Executors.newFixedThreadPool(16);
            running = true;
            lastError = null;
            listener = new Thread(this::loop, "dns-server");
            listener.setDaemon(true);
            listener.start();
            log.info("DNS filter listening on UDP port {} (upstream {})", port, upstream);
            return true;
        } catch (Exception e) {
            lastError = e.getMessage();
            running = false;
            log.warn("DNS filter failed to start on port {}: {}", port, e.getMessage());
            return false;
        }
    }

    @PreDestroy
    public synchronized void stop() {
        running = false;
        if (socket != null) {
            socket.close();
        }
        if (workers != null) {
            workers.shutdownNow();
        }
        if (listener != null) {
            listener.interrupt();
        }
    }

    private void loop() {
        byte[] buffer = new byte[4096];
        while (running) {
            try {
                DatagramPacket packet = new DatagramPacket(buffer.clone(), buffer.length);
                socket.receive(packet);
                workers.submit(() -> handle(packet));
            } catch (Exception e) {
                if (running) {
                    log.debug("DNS receive error: {}", e.getMessage());
                }
            }
        }
    }

    private void handle(DatagramPacket packet) {
        try {
            byte[] data = new byte[packet.getLength()];
            System.arraycopy(packet.getData(), packet.getOffset(), data, 0, packet.getLength());
            Message query = new Message(data);
            Record question = query.getQuestion();
            String sourceIp = packet.getAddress().getHostAddress();

            byte[] out;
            if (question != null && filter.isBlocked(sourceIp, question.getName().toString())) {
                filter.countBlocked();
                out = sinkhole(query, question).toWire(maxUdp(query));
            } else {
                filter.countAllowed();
                Message response = resolver.send(query);
                out = response.toWire(maxUdp(query));
            }
            socket.send(new DatagramPacket(out, out.length, packet.getAddress(), packet.getPort()));
        } catch (Exception e) {
            log.debug("DNS handling error: {}", e.getMessage());
        }
    }

    private Message sinkhole(Message query, Record question) throws Exception {
        Message resp = new Message(query.getHeader().getID());
        resp.getHeader().setFlag(Flags.QR);
        resp.getHeader().setFlag(Flags.RA);
        if (query.getHeader().getFlag(Flags.RD)) {
            resp.getHeader().setFlag(Flags.RD);
        }
        resp.addRecord(question, Section.QUESTION);
        Name name = question.getName();
        int type = question.getType();
        if (type == Type.A) {
            resp.addRecord(new ARecord(name, DClass.IN, 60, InetAddress.getByName("0.0.0.0")), Section.ANSWER);
        } else if (type == Type.AAAA) {
            resp.addRecord(new AAAARecord(name, DClass.IN, 60, InetAddress.getByName("::")), Section.ANSWER);
        } else {
            resp.getHeader().setRcode(Rcode.NXDOMAIN);
        }
        return resp;
    }

    private int maxUdp(Message query) {
        OPTRecord opt = query.getOPT();
        return opt != null ? Math.max(512, opt.getPayloadSize()) : 512;
    }

    // ----- status -----
    public boolean isRunning() { return running; }
    public int getPort() { return port; }
    public String getUpstream() { return upstream; }
    public String getLastError() { return lastError; }
}
