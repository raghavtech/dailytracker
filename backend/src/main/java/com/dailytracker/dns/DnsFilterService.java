package com.dailytracker.dns;

import com.dailytracker.network.NetworkService;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Decides whether a DNS query should be blocked, based on which device (by MAC,
 * resolved from the source IP via ARP) made it and which blocklists that device
 * is assigned. Blocking a domain also blocks its subdomains.
 */
@Service
public class DnsFilterService {

    private final BlocklistRepository blocklists;
    private final DeviceBlockRepository deviceBlocks;
    private final NetworkService network;

    /** MAC (upper) → set of blocked domains (lower, no leading dot). Rebuilt on change. */
    private volatile Map<String, Set<String>> macToDomains = Map.of();

    // Short-lived IP→MAC cache so we don't shell out to arp on every query.
    private volatile Map<String, String> arpCache = Map.of();
    private volatile Set<String> localIps = Set.of();
    private volatile String hostMac;
    private volatile long arpCachedAt = 0;

    private final AtomicLong blockedCount = new AtomicLong();
    private final AtomicLong allowedCount = new AtomicLong();

    public DnsFilterService(BlocklistRepository blocklists, DeviceBlockRepository deviceBlocks,
                            NetworkService network) {
        this.blocklists = blocklists;
        this.deviceBlocks = deviceBlocks;
        this.network = network;
        reload();
    }

    /** Rebuilds the MAC→domains rules from the database. Call after any change. */
    public synchronized void reload() {
        Map<Long, Set<String>> listDomains = new HashMap<>();
        for (Blocklist bl : blocklists.findAll()) {
            listDomains.put(bl.getId(), parseDomains(bl.getDomains()));
        }
        Map<String, Set<String>> rules = new HashMap<>();
        for (DeviceBlock db : deviceBlocks.findAll()) {
            Set<String> domains = listDomains.get(db.getBlocklistId());
            if (domains == null || domains.isEmpty()) {
                continue;
            }
            rules.computeIfAbsent(db.getMac().toUpperCase(), k -> new HashSet<>()).addAll(domains);
        }
        macToDomains = rules;
    }

    /** True if the query from {@code sourceIp} for {@code queryName} should be sinkholed. */
    public boolean isBlocked(String sourceIp, String queryName) {
        String mac = resolveMac(sourceIp);
        if (mac == null) {
            return false;
        }
        Set<String> domains = macToDomains.get(mac.toUpperCase());
        if (domains == null || domains.isEmpty()) {
            return false;
        }
        String name = normalizeName(queryName);
        // Match the domain or any parent (block example.com => www.example.com too).
        String probe = name;
        while (probe != null) {
            if (domains.contains(probe)) {
                return true;
            }
            int dot = probe.indexOf('.');
            probe = dot < 0 ? null : probe.substring(dot + 1);
        }
        return false;
    }

    public void countBlocked() { blockedCount.incrementAndGet(); }
    public void countAllowed() { allowedCount.incrementAndGet(); }
    public long getBlockedCount() { return blockedCount.get(); }
    public long getAllowedCount() { return allowedCount.get(); }

    private String resolveMac(String ip) {
        long now = System.currentTimeMillis();
        if (now - arpCachedAt > 30_000) {
            try {
                arpCache = network.arpIpToMac();
                localIps = network.localIpv4s();
                hostMac = network.hostMac();
            } catch (Exception ignored) {
                // keep stale cache
            }
            arpCachedAt = now;
        }
        String mac = arpCache.get(ip);
        if (mac == null && (ip.startsWith("127.") || localIps.contains(ip))) {
            mac = hostMac; // queries from this Mac itself map to the host device
        }
        return mac;
    }

    private Set<String> parseDomains(String raw) {
        Set<String> out = new HashSet<>();
        if (raw == null) {
            return out;
        }
        for (String token : raw.split("[\\s,]+")) {
            String d = token.trim().toLowerCase();
            if (d.isEmpty() || d.startsWith("#")) {
                continue;
            }
            if (d.startsWith("*.")) d = d.substring(2);
            if (d.startsWith(".")) d = d.substring(1);
            // strip scheme/path if a URL was pasted
            d = d.replaceFirst("^https?://", "");
            int slash = d.indexOf('/');
            if (slash >= 0) d = d.substring(0, slash);
            if (!d.isEmpty()) out.add(d);
        }
        return out;
    }

    private String normalizeName(String name) {
        String n = name.toLowerCase();
        return n.endsWith(".") ? n.substring(0, n.length() - 1) : n;
    }
}
