package com.dailytracker.brain;

import com.dailytracker.common.BaseEntity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/** Something durable the brain knows about its owner: name, family, work, where they live, preferences… */
@Entity
@Table(name = "brain_self_facts", indexes = @Index(name = "idx_self_owner", columnList = "ownerId"))
public class SelfFact extends BaseEntity {

    @Column(nullable = false)
    private Long ownerId;

    /** One of {@link SelfService#CATEGORIES}. */
    @Column(nullable = false)
    private String category;

    /** First-person statement, e.g. "My sister Noor lives in Lisbon". */
    @Column(nullable = false, length = 1000)
    private String statement;

    /** LEARNED (from a brain dump) or MANUAL. */
    private String source;

    @JsonIgnore
    @Column(columnDefinition = "BLOB")
    private byte[] embedding;

    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }
    public String getStatement() { return statement; }
    public void setStatement(String statement) { this.statement = statement; }
    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }
    public byte[] getEmbedding() { return embedding; }
    public void setEmbedding(byte[] embedding) { this.embedding = embedding; }
}
