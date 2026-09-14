package com.dailytracker.brain;

import com.dailytracker.common.BaseEntity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/** A topic cluster of thoughts, placed at a fixed anchor ("slot") inside the brain. */
@Entity
@Table(name = "brain_regions", indexes = @Index(name = "idx_region_owner", columnList = "ownerId"))
public class Region extends BaseEntity {

    @Column(nullable = false)
    private Long ownerId;

    private String label;

    private String keywords;

    private String color;

    /** Index into {@link BrainLayout#SLOTS}. */
    private int slot;

    private int size;

    @JsonIgnore
    @Column(columnDefinition = "BLOB")
    private byte[] centroid;

    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public String getLabel() { return label; }
    public void setLabel(String label) { this.label = label; }
    public String getKeywords() { return keywords; }
    public void setKeywords(String keywords) { this.keywords = keywords; }
    public String getColor() { return color; }
    public void setColor(String color) { this.color = color; }
    public int getSlot() { return slot; }
    public void setSlot(int slot) { this.slot = slot; }
    public int getSize() { return size; }
    public void setSize(int size) { this.size = size; }
    public byte[] getCentroid() { return centroid; }
    public void setCentroid(byte[] centroid) { this.centroid = centroid; }
}
