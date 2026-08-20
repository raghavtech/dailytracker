package com.dailytracker.common;

import com.dailytracker.user.User;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MappedSuperclass;

/**
 * Base class for every entity that belongs to a single user. The {@code owner}
 * column is populated on create and enforced on every read/update/delete so each
 * family member only ever sees their own data.
 *
 * <p>The column is left nullable at the database level so that the pre-existing
 * single-user rows keep loading; they are back-filled to the first account that
 * signs up (see the orphan-claim step). New rows always set an owner.
 */
@MappedSuperclass
public abstract class OwnedEntity extends BaseEntity {

    @JsonIgnore
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "owner_id")
    private User owner;

    public User getOwner() {
        return owner;
    }

    public void setOwner(User owner) {
        this.owner = owner;
    }
}
