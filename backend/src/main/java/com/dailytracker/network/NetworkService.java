package com.dailytracker.network;

import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Discovers devices on the local network by pinging the host's /24 subnet to
 * populate the ARP table, then reading ARP for IP↔MAC pairs. Read-only.
 * macOS-oriented (uses {@code ping}/{@code arp}); the app runs on the family Mac.
 */
@Service
public class NetworkService {

    private static final Pattern ARP_LINE =
            Pattern.compile("\\((\\d{1,3}(?:\\.\\d{1,3}){3})\\) at ([0-9a-fA-F:]{11,17})");

    /** A small, partial OUI→vendor map for common home devices. */
    private static final Map<String, String> OUI = Map.ofEntries(
            Map.entry("A4:83:E7", "Apple"), Map.entry("F0:18:98", "Apple"), Map.entry("3C:22:FB", "Apple"),
            Map.entry("F4:5C:89", "Apple"), Map.entry("DC:A9:04", "Apple"), Map.entry("88:66:5A", "Apple"),
            Map.entry("F8:FF:C2", "Apple"), Map.entry("BC:D0:74", "Apple"), Map.entry("8C:85:90", "Apple"),
            Map.entry("00:1A:11", "Google"), Map.entry("F4:F5:E8", "Google/Nest"), Map.entry("1C:F2:9A", "Google"),
            Map.entry("44:65:0D", "Amazon"), Map.entry("FC:65:DE", "Amazon"), Map.entry("68:37:E9", "Amazon"),
            Map.entry("B8:27:EB", "Raspberry Pi"), Map.entry("DC:A6:32", "Raspberry Pi"), Map.entry("E4:5F:01", "Raspberry Pi"),
            Map.entry("D8:3A:DD", "Raspberry Pi"),
            Map.entry("00:1D:D8", "Microsoft"), Map.entry("00:15:5D", "Microsoft (Hyper-V)"),
            Map.entry("A0:99:9B", "Samsung"), Map.entry("5C:0A:5B", "Samsung"), Map.entry("8C:77:12", "Samsung"),
            Map.entry("AC:5F:3E", "Samsung"),
            Map.entry("50:C7:BF", "TP-Link"), Map.entry("D8:07:B6", "TP-Link"),
            Map.entry("A0:63:91", "Netgear"), Map.entry("9C:3D:CF", "Netgear"),
            Map.entry("B0:A7:37", "Roku"), Map.entry("DC:3A:5E", "Roku"),
            Map.entry("54:2A:1B", "Sonos"), Map.entry("48:A6:B8", "Sonos"),
            Map.entry("24:0A:C4", "Espressif (IoT)"), Map.entry("A4:CF:12", "Espressif (IoT)"),
            Map.entry("3C:71:BF", "Espressif (IoT)"),
            Map.entry("00:1B:63", "Apple"), Map.entry("00:0C:29", "VMware"), Map.entry("00:50:56", "VMware"));

    private final DeviceLabelRepository labels;

    private volatile List<NetworkDevice> lastScan = List.of();
    private volatile Instant lastScanAt;

    public NetworkService(DeviceLabelRepository labels) {
        this.labels = labels;
    }

    public List<NetworkDevice> lastResults() {
        return applyLabels(lastScan);
    }

    public Instant lastScanTime() {
        return lastScanAt;
    }

    /** Sets or clears (blank) the friendly name for a device MAC. */
    public void setLabel(String mac, String label) {
        String normalized = normalizeMac(mac);
        DeviceLabel existing = labels.findByMac(normalized).orElse(null);
        if (label == null || label.isBlank()) {
            if (existing != null) labels.delete(existing);
            return;
        }
        if (existing == null) {
            existing = new DeviceLabel();
            existing.setMac(normalized);
        }
        existing.setLabel(label.trim());
        labels.save(existing);
    }

    private List<NetworkDevice> applyLabels(List<NetworkDevice> devices) {
        if (devices.isEmpty()) {
            return devices;
        }
        Map<String, String> byMac = new java.util.HashMap<>();
        for (DeviceLabel l : labels.findAll()) {
            byMac.put(l.getMac(), l.getLabel());
        }
        List<NetworkDevice> out = new ArrayList<>(devices.size());
        for (NetworkDevice d : devices) {
            String label = d.mac() == null ? null : byMac.get(d.mac());
            out.add(label == null ? d : d.withLabel(label));
        }
        return out;
    }

    public synchronized List<NetworkDevice> scan() {
        Set<String> localIps = localIpv4s();
        String base = subnetBase(localIps);
        Set<String> alive = ConcurrentHashMap.newKeySet();

        if (base != null) {
            ExecutorService pool = Executors.newFixedThreadPool(128);
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 1; i <= 254; i++) {
                String ip = base + i;
                futures.add(pool.submit(() -> {
                    if (ping(ip)) alive.add(ip);
                }));
            }
            for (Future<?> f : futures) {
                try {
                    f.get(3, TimeUnit.SECONDS);
                } catch (Exception ignored) {
                    // leave that host as not-alive
                }
            }
            pool.shutdownNow();
        }

        Map<String, String> arp = arpTable();
        Map<String, String> mdns = mdnsNames();

        TreeSet<String> ips = new TreeSet<>(ipComparator());
        ips.addAll(alive);
        ips.addAll(arp.keySet());
        ips.addAll(localIps);

        // For devices mDNS didn't name (e.g. Windows PCs), try a NetBIOS name lookup.
        List<String> nbCandidates = ips.stream()
                .filter(ip -> !mdns.containsKey(ip) && !localIps.contains(ip) && !isMulticastOrBroadcast(ip, arp.get(ip)))
                .toList();
        Map<String, String> netbios = netbiosNames(nbCandidates);

        String hostMac = hostMac();
        List<NetworkDevice> devices = new ArrayList<>();
        for (String ip : ips) {
            String mac = arp.get(ip);
            if (isMulticastOrBroadcast(ip, mac)) {
                continue; // skip multicast/broadcast pseudo-entries, not real devices
            }
            boolean isThis = localIps.contains(ip);
            if (mac == null && isThis) {
                mac = hostMac; // ARP doesn't list self; use the interface MAC so it's targetable
            }
            boolean online = alive.contains(ip) || isThis;
            // Prefer Bonjour name, then NetBIOS (Windows), then reverse DNS.
            String host = mdns.get(ip);
            if (host == null) host = netbios.get(ip);
            if (host == null) host = hostname(ip);
            String vendor = isThis ? "This computer" : vendorFor(mac);
            devices.add(new NetworkDevice(ip, mac, host, vendor, null, online, isThis));
        }
        lastScan = devices;
        lastScanAt = Instant.now();
        return applyLabels(devices);
    }

    // ----- helpers -----
    private boolean ping(String ip) {
        try {
            Process p = new ProcessBuilder("/sbin/ping", "-c", "1", "-t", "1", ip)
                    .redirectErrorStream(true).start();
            if (!p.waitFor(2, TimeUnit.SECONDS)) {
                p.destroyForcibly();
                return false;
            }
            return p.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    /** Current ARP table as IP → normalized MAC (used by the DNS filter to identify devices). */
    public Map<String, String> arpIpToMac() {
        return arpTable();
    }

    private Map<String, String> arpTable() {
        Map<String, String> map = new LinkedHashMap<>();
        try {
            Process p = new ProcessBuilder("/usr/sbin/arp", "-a").redirectErrorStream(true).start();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) {
                    Matcher m = ARP_LINE.matcher(line);
                    if (m.find()) {
                        map.put(m.group(1), normalizeMac(m.group(2)));
                    }
                }
            }
            p.waitFor(5, TimeUnit.SECONDS);
        } catch (Exception ignored) {
            // return whatever we parsed
        }
        return map;
    }

    private static final String DNS_SD = "/usr/bin/dns-sd";
    /** Bonjour service types that carry a friendly device name. */
    private static final List<String> MDNS_TYPES = List.of(
            "_companion-link._tcp", "_airplay._tcp", "_raop._tcp", "_googlecast._tcp",
            "_smb._tcp", "_ssh._tcp", "_ipp._tcp", "_printer._tcp",
            "_homekit._tcp", "_device-info._tcp", "_http._tcp");
    private static final Pattern BROWSE_ADD =
            Pattern.compile("\\bAdd\\b\\s+\\d+\\s+\\d+\\s+\\S+\\s+_\\S+\\._(?:tcp|udp)\\.\\s+(.+?)\\s*$");
    private static final Pattern REACHED_AT = Pattern.compile("can be reached at\\s+(\\S+?):");
    private static final Pattern IPV4 = Pattern.compile("(\\d{1,3}(?:\\.\\d{1,3}){3})");

    /**
     * Discovers friendly device names via the native mDNS resolver (dns-sd) and maps
     * them to IPv4 addresses: browse services → resolve each to a .local host → look
     * up that host's address. Uses dns-sd because JmDNS can't share port 5353 with
     * macOS's own mDNSResponder.
     */
    private Map<String, String> mdnsNames() {
        // instance name -> service type (dedup across types)
        Map<String, String> instanceType = new java.util.concurrent.ConcurrentHashMap<>();
        runParallel(MDNS_TYPES, type -> {
            for (String line : runTool(1800, DNS_SD, "-B", type, "local.")) {
                Matcher m = BROWSE_ADD.matcher(line);
                if (m.find()) {
                    instanceType.putIfAbsent(m.group(1).trim(), type);
                }
            }
        });

        // instance -> target .local host
        Map<String, String> instanceHost = new java.util.concurrent.ConcurrentHashMap<>();
        runParallel(new ArrayList<>(instanceType.keySet()), instance -> {
            String type = instanceType.get(instance);
            for (String line : runTool(1500, DNS_SD, "-L", instance, type, "local.")) {
                Matcher m = REACHED_AT.matcher(line);
                if (m.find()) {
                    instanceHost.put(instance, stripDot(m.group(1)));
                    break;
                }
            }
        });

        // host -> IPv4(s), then map ip -> friendly instance name
        Map<String, String> byIp = new java.util.concurrent.ConcurrentHashMap<>();
        runParallel(new ArrayList<>(instanceHost.entrySet()), entry -> {
            String instance = entry.getKey();
            String host = entry.getValue();
            for (String line : runTool(1500, DNS_SD, "-G", "v4", host)) {
                if (!line.contains("Add")) continue;
                Matcher m = IPV4.matcher(line);
                while (m.find()) {
                    String ip = m.group(1);
                    if (!ip.startsWith("127.")) {
                        byIp.putIfAbsent(ip, cleanName(instance));
                    }
                }
            }
        });
        return byIp;
    }

    /** Runs a command, collecting stdout for up to {@code seconds}, then killing it. */
    private List<String> runTool(int millis, String... cmd) {
        List<String> lines = java.util.Collections.synchronizedList(new ArrayList<>());
        try {
            Process p = new ProcessBuilder(cmd).redirectErrorStream(true).start();
            Thread reader = new Thread(() -> {
                try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                    String l;
                    while ((l = r.readLine()) != null) lines.add(l);
                } catch (Exception ignored) {
                    // process killed
                }
            });
            reader.setDaemon(true);
            reader.start();
            if (!p.waitFor(millis, TimeUnit.MILLISECONDS)) {
                p.destroyForcibly();
            }
            reader.join(300);
        } catch (Exception ignored) {
            // tool unavailable
        }
        return new ArrayList<>(lines);
    }

    private <T> void runParallel(List<T> items, java.util.function.Consumer<T> task) {
        if (items.isEmpty()) return;
        ExecutorService pool = Executors.newFixedThreadPool(Math.min(8, items.size()));
        List<Future<?>> futures = new ArrayList<>();
        for (T item : items) futures.add(pool.submit(() -> task.accept(item)));
        for (Future<?> f : futures) {
            try {
                f.get(4, TimeUnit.SECONDS);
            } catch (Exception ignored) {
                // skip
            }
        }
        pool.shutdownNow();
    }

    /** Looks up NetBIOS (Windows) computer names via macOS's smbutil. */
    private Map<String, String> netbiosNames(List<String> ips) {
        Map<String, String> res = new java.util.concurrent.ConcurrentHashMap<>();
        runParallel(ips, ip -> {
            for (String line : runTool(2000, "/usr/bin/smbutil", "status", ip)) {
                String t = line.trim();
                if (t.regionMatches(true, 0, "Server:", 0, "Server:".length())) {
                    String name = t.substring("Server:".length()).trim();
                    if (!name.isEmpty()) res.put(ip, name);
                    break;
                }
            }
        });
        return res;
    }

    private String stripDot(String s) {
        return s.endsWith(".") ? s.substring(0, s.length() - 1) : s;
    }

    /** Strips the "&lt;deviceid&gt;@" prefix that AirPlay/RAOP puts on names. */
    private static final Pattern ID_PREFIX = Pattern.compile("^[A-Za-z0-9]{6,}@(.+)$");

    private String cleanName(String instance) {
        Matcher m = ID_PREFIX.matcher(instance);
        return m.matches() ? m.group(1).trim() : instance;
    }

    private String hostname(String ip) {
        try {
            String h = InetAddress.getByName(ip).getCanonicalHostName();
            return (h == null || h.equals(ip)) ? null : h;
        } catch (Exception e) {
            return null;
        }
    }

    public Set<String> localIpv4s() {
        Set<String> ips = new java.util.HashSet<>();
        try {
            for (NetworkInterface ni : java.util.Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    if (ia.getAddress() instanceof java.net.Inet4Address a) {
                        ips.add(a.getHostAddress());
                    }
                }
            }
        } catch (Exception ignored) {
            // best effort
        }
        return ips;
    }

    /** The MAC of this Mac's primary LAN interface (so the host can be a targetable device). */
    public String hostMac() {
        try {
            for (NetworkInterface ni : java.util.Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                boolean privateV4 = ni.getInterfaceAddresses().stream()
                        .anyMatch(ia -> ia.getAddress() instanceof java.net.Inet4Address a
                                && (a.getHostAddress().startsWith("192.168.")
                                || a.getHostAddress().startsWith("10.") || isPrivate172(a.getHostAddress())));
                byte[] mac = ni.getHardwareAddress();
                if (privateV4 && mac != null && mac.length == 6) {
                    StringBuilder sb = new StringBuilder();
                    for (int i = 0; i < mac.length; i++) {
                        if (i > 0) sb.append(':');
                        sb.append(String.format("%02X", mac[i]));
                    }
                    return sb.toString();
                }
            }
        } catch (Exception ignored) {
            // best effort
        }
        return null;
    }

    /** The first private-range IPv4's /24 base, e.g. "192.168.1." */
    private String subnetBase(Set<String> localIps) {
        for (String ip : localIps) {
            if (ip.startsWith("192.168.") || ip.startsWith("10.") || isPrivate172(ip)) {
                int last = ip.lastIndexOf('.');
                return ip.substring(0, last + 1);
            }
        }
        return null;
    }

    private boolean isPrivate172(String ip) {
        if (!ip.startsWith("172.")) return false;
        try {
            int second = Integer.parseInt(ip.split("\\.")[1]);
            return second >= 16 && second <= 31;
        } catch (Exception e) {
            return false;
        }
    }

    /** True for multicast/broadcast pseudo-addresses that aren't real hosts. */
    private boolean isMulticastOrBroadcast(String ip, String mac) {
        if (mac != null) {
            String m = mac.toUpperCase();
            if (m.equals("FF:FF:FF:FF:FF:FF") || m.startsWith("01:00:5E") || m.startsWith("33:33")) {
                return true;
            }
        }
        if (ip.endsWith(".255")) {
            return true;
        }
        try {
            int first = Integer.parseInt(ip.split("\\.")[0]);
            return first >= 224; // 224.0.0.0+ = multicast/reserved
        } catch (Exception e) {
            return false;
        }
    }

    private String vendorFor(String mac) {
        if (mac == null || mac.length() < 8) return null;
        String prefix = mac.substring(0, 8).toUpperCase();
        // A locally-administered address (2nd hex nibble is 2/6/A/E) is a randomized MAC.
        try {
            int firstOctet = Integer.parseInt(mac.substring(0, 2), 16);
            if ((firstOctet & 0x02) != 0 && !OUI.containsKey(prefix)) {
                return "Private (randomized MAC)";
            }
        } catch (NumberFormatException ignored) {
            // fall through
        }
        return OUI.getOrDefault(prefix, "Unknown");
    }

    private String normalizeMac(String mac) {
        String[] parts = mac.split(":");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) sb.append(':');
            if (parts[i].length() == 1) sb.append('0');
            sb.append(parts[i].toUpperCase());
        }
        return sb.toString();
    }

    private Comparator<String> ipComparator() {
        return Comparator.comparingLong(ip -> {
            String[] o = ip.split("\\.");
            long v = 0;
            for (String part : o) v = (v << 8) + Integer.parseInt(part);
            return v;
        });
    }
}
