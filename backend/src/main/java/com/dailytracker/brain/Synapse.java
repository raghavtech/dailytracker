package com.dailytracker.brain;

import com.dailytracker.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * A weighted, undirected link between two thoughts ({@code fromId < toId}); at most
 * one row per pair. Brain-internal rows carry a plain {@code ownerId} rather than
 * extending OwnedEntity: they are never exposed individually and are read in bulk,
 * so the eager owner join would be pure overhead.
 */
@Entity
@Table(name = "brain_synapses", indexes = {
        @Index(name = "idx_synapse_owner", columnList = "ownerId"),
        @Index(name = "idx_synapse_from", columnList = "fromId"),
        @Index(name = "idx_synapse_to", columnList = "toId")
})
public class Synapse extends BaseEntity {

    public enum Type {
        /** Similar meaning (embedding cosine). Decays and can be pruned. */
        SEMANTIC,
        /** Thoughts that were active together (Hebbian learning). Decays and can be pruned. */
        HEBBIAN,
        /** Shared tag or a mentioned contact. */
        ENTITY,
        /** Insight → the thoughts it was dreamt from. */
        DERIVED,
        /** Linked by the user by hand. Never decays. */
        EXPLICIT;

        public boolean prunable() {
            return this == SEMANTIC || this == HEBBIAN;
        }
    }

    @Column(nullable = false)
    private Long ownerId;

    @Column(nullable = false)
    private Long fromId;

    @Column(nullable = false)
    private Long toId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Type type;

    private double weight;

    private int fireCount;

    private Instant lastFiredAt;

    /** Human-readable why, e.g. "Shared tag: physics · 62% similar". */
    @Column(length = 500)
    private String reason;

    public Long other(Long thoughtId) {
        return fromId.equals(thoughtId) ? toId : fromId;
    }

    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public Long getFromId() { return fromId; }
    public void setFromId(Long fromId) { this.fromId = fromId; }
    public Long getToId() { return toId; }
    public void setToId(Long toId) { this.toId = toId; }
    public Type getType() { return type; }
    public void setType(Type type) { this.type = type; }
    public double getWeight() { return weight; }
    public void setWeight(double weight) { this.weight = weight; }
    public int getFireCount() { return fireCount; }
    public void setFireCount(int fireCount) { this.fireCount = fireCount; }
    public Instant getLastFiredAt() { return lastFiredAt; }
    public void setLastFiredAt(Instant lastFiredAt) { this.lastFiredAt = lastFiredAt; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
}
