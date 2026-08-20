package com.dailytracker.dns;

import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/dns")
public class DnsController {

    private final DnsServer server;
    private final DnsFilterService filter;
    private final DeviceBlockRepository deviceBlocks;

    public DnsController(DnsServer server, DnsFilterService filter, DeviceBlockRepository deviceBlocks) {
        this.server = server;
        this.filter = filter;
        this.deviceBlocks = deviceBlocks;
    }

    @GetMapping("/status")
    public Status status() {
        return currentStatus();
    }

    @PostMapping("/start")
    public Status start() {
        server.start();
        return currentStatus();
    }

    @PostMapping("/stop")
    public Status stop() {
        server.stop();
        return currentStatus();
    }

    /** All device→blocklist assignments (for showing blocking per device). */
    @GetMapping("/assignments")
    public List<DeviceBlock> assignments() {
        return deviceBlocks.findAll();
    }

    @PostMapping("/assign")
    public List<DeviceBlock> assign(@RequestBody AssignRequest req) {
        String mac = req.mac() == null ? "" : req.mac().trim().toUpperCase();
        if (!mac.isEmpty() && req.blocklistId() != null
                && !deviceBlocks.existsByMacAndBlocklistId(mac, req.blocklistId())) {
            DeviceBlock db = new DeviceBlock();
            db.setMac(mac);
            db.setBlocklistId(req.blocklistId());
            deviceBlocks.save(db);
            filter.reload();
        }
        return deviceBlocks.findAll();
    }

    @DeleteMapping("/assign")
    public List<DeviceBlock> unassign(@RequestParam String mac, @RequestParam Long blocklistId) {
        deviceBlocks.deleteByMacAndBlocklistId(mac.trim().toUpperCase(), blocklistId);
        filter.reload();
        return deviceBlocks.findAll();
    }

    private Status currentStatus() {
        return new Status(server.isRunning(), server.getPort(), server.getUpstream(),
                server.getLastError(), filter.getBlockedCount(), filter.getAllowedCount());
    }

    public record AssignRequest(String mac, Long blocklistId) {
    }

    public record Status(boolean running, int port, String upstream, String lastError,
                         long blocked, long allowed) {
    }
}
