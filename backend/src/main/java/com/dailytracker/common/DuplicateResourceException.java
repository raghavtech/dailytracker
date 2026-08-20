package com.dailytracker.common;

/**
 * Thrown when a request would create or update an entity into a duplicate of an
 * existing one (e.g. a bookmark with a URL that already exists). Mapped to HTTP 409.
 */
public class DuplicateResourceException extends RuntimeException {

    public DuplicateResourceException(String message) {
        super(message);
    }
}
