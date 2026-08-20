package com.dailytracker.network;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;

/** Lists devices on the local network. Any signed-in family member can view. */
@RestController
@RequestMapping("/api/network")
public class NetworkController {

    private final NetworkService service;

    public NetworkController(NetworkService service) {
        this.service = service;
    }

    /** Returns the most recent scan (empty until the first scan is run). */
    @GetMapping("/devices")
    public ScanResult devices() {
        return new ScanResult(service.lastResults(), service.lastScanTime());
    }

    /** Runs a fresh scan (takes a few seconds) and returns the results. */
    @PostMapping("/scan")
    public ScanResult scan() {
        List<NetworkDevice> devices = service.scan();
        return new ScanResult(devices, service.lastScanTime());
    }

    /** Sets (or clears, when blank) the friendly name for a device MAC. */
    @PutMapping("/label")
    public ScanResult setLabel(@RequestBody LabelRequest req) {
        service.setLabel(req.mac(), req.label());
        return new ScanResult(service.lastResults(), service.lastScanTime());
    }

    public record LabelRequest(String mac, String label) {
    }

    public record ScanResult(List<NetworkDevice> devices, Instant scannedAt) {
    }
}
