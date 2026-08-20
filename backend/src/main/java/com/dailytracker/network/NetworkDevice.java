package com.dailytracker.network;

/** A device discovered on the local network. */
public record NetworkDevice(
        String ip,
        String mac,
        String hostname,
        String vendor,
        String label,
        boolean online,
        boolean thisComputer) {

    /** Same device with a friendly label applied. */
    public NetworkDevice withLabel(String newLabel) {
        return new NetworkDevice(ip, mac, hostname, vendor, newLabel, online, thisComputer);
    }
}

