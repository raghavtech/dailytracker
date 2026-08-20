package com.dailytracker.dns;

import com.dailytracker.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/**
 * A named set of domains to block (e.g. "Social media"). Shared across the
 * household. Domains are stored one per line; blocking a domain also blocks its
 * subdomains.
 */
@Entity
@Table(name = "blocklists")
public class Blocklist extends BaseEntity {

    @NotBlank
    private String name;

    /** Newline-separated domains, e.g. "facebook.com\ninstagram.com". */
    @Column(length = 200000)
    private String domains;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getDomains() {
        return domains;
    }

    public void setDomains(String domains) {
        this.domains = domains;
    }
}
