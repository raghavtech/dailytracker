package com.dailytracker.common;

import com.dailytracker.user.User;

import java.util.Optional;

/** Helper for enforcing that an entity belongs to the current user. */
public final class Ownership {

    private Ownership() {
    }

    /**
     * Returns the entity only if it exists and is owned by {@code me}. Otherwise
     * throws {@link ResourceNotFoundException} — a 404, not a 403, so we don't
     * leak the existence of other users' data.
     */
    public static <T extends OwnedEntity> T requireOwned(Optional<T> found, User me,
                                                         String resource, Long id) {
        return found
                .filter(e -> e.getOwner() != null && me != null
                        && e.getOwner().getId().equals(me.getId()))
                .orElseThrow(() -> new ResourceNotFoundException(resource, id));
    }
}
