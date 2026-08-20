package com.dailytracker.dns;

import com.dailytracker.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/**
 * Assigns a blocklist to a device (by MAC). A device may have several; its
 * effective block set is the union of its assigned blocklists' domains.
 */
@Entity
@Table(name = "device_blocks")
public class DeviceBlock extends BaseEntity {

    @Column(nullable = false)
    private String mac;

    @Column(nullable = false)
    private Long blocklistId;

    public String getMac() {
        return mac;
    }

    public void setMac(String mac) {
        this.mac = mac;
    }

    public Long getBlocklistId() {
        return blocklistId;
    }

    public void setBlocklistId(Long blocklistId) {
        this.blocklistId = blocklistId;
    }
}
