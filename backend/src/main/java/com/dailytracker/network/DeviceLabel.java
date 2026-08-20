package com.dailytracker.network;

import com.dailytracker.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/**
 * A friendly name a family gives a network device, keyed by its MAC address.
 * Shared across the household (not owned by a single user), so everyone sees the
 * same labels ("Mahathi's laptop") when viewing the network.
 */
@Entity
@Table(name = "device_labels")
public class DeviceLabel extends BaseEntity {

    @NotBlank
    @Column(nullable = false, unique = true)
    private String mac;

    @NotBlank
    private String label;

    public String getMac() {
        return mac;
    }

    public void setMac(String mac) {
        this.mac = mac;
    }

    public String getLabel() {
        return label;
    }

    public void setLabel(String label) {
        this.label = label;
    }
}
