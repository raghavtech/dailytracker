package com.dailytracker.brain;

import com.dailytracker.common.OwnedEntity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * A neuron: one item the user saved (note, memory, bookmark, …), a quick-captured
 * thought, or an insight the brain dreamt up.
 */
@Entity
@Table(name = "brain_thoughts", indexes = {
        @Index(name = "idx_thought_owner", columnList = "owner_id"),
        @Index(name = "idx_thought_source", columnList = "owner_id,sourceType,sourceId")
})
public class Thought extends OwnedEntity {

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private BrainSourceType sourceType;

    /** Id of the originating row; null for RAW and INSIGHT. */
    private Long sourceId;

    @Column(length = 500)
    private String title;

    @Column(length = 8000)
    private String text;

    private String tags;

    /** Hash of the embedded text, so unchanged updates skip re-embedding. */
    @JsonIgnore
    private String contentHash;

    /** Unit-length float32 vector, little-endian. */
    @JsonIgnore
    @Column(columnDefinition = "BLOB")
    private byte[] embedding;

    /** Topic cluster; null while the thought is still in the hippocampus (not yet consolidated). */
    private Long regionId;

    /** Long-term memory strength, 0..1. Grows with each recall. */
    private double strength;

    /** Forgetting-curve stability in days: retrievability = e^(-daysSinceRecall / stability). */
    private double stability;

    private int recallCount;

    private Instant lastRecalledAt;

    private double salience;

    /** Stable position inside the brain volume (recomputed each sleep). */
    private double x;
    private double y;
    private double z;

    public double retrievability(Instant now) {
        return retrievability(lastRecalledAt != null ? lastRecalledAt : getCreatedAt(), stability, now);
    }

    /** Ebbinghaus forgetting curve: e^(-days since last recall / stability). */
    static double retrievability(Instant lastTouched, double stability, Instant now) {
        if (lastTouched == null) return 1;
        double days = Math.max(0, (now.toEpochMilli() - lastTouched.toEpochMilli()) / 86_400_000.0);
        return Math.exp(-days / Math.max(0.5, stability));
    }

    public BrainSourceType getSourceType() { return sourceType; }
    public void setSourceType(BrainSourceType sourceType) { this.sourceType = sourceType; }
    public Long getSourceId() { return sourceId; }
    public void setSourceId(Long sourceId) { this.sourceId = sourceId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getText() { return text; }
    public void setText(String text) { this.text = text; }
    public String getTags() { return tags; }
    public void setTags(String tags) { this.tags = tags; }
    public String getContentHash() { return contentHash; }
    public void setContentHash(String contentHash) { this.contentHash = contentHash; }
    public byte[] getEmbedding() { return embedding; }
    public void setEmbedding(byte[] embedding) { this.embedding = embedding; }
    public Long getRegionId() { return regionId; }
    public void setRegionId(Long regionId) { this.regionId = regionId; }
    public double getStrength() { return strength; }
    public void setStrength(double strength) { this.strength = strength; }
    public double getStability() { return stability; }
    public void setStability(double stability) { this.stability = stability; }
    public int getRecallCount() { return recallCount; }
    public void setRecallCount(int recallCount) { this.recallCount = recallCount; }
    public Instant getLastRecalledAt() { return lastRecalledAt; }
    public void setLastRecalledAt(Instant lastRecalledAt) { this.lastRecalledAt = lastRecalledAt; }
    public double getSalience() { return salience; }
    public void setSalience(double salience) { this.salience = salience; }
    public double getX() { return x; }
    public void setX(double x) { this.x = x; }
    public double getY() { return y; }
    public void setY(double y) { this.y = y; }
    public double getZ() { return z; }
    public void setZ(double z) { this.z = z; }
}
