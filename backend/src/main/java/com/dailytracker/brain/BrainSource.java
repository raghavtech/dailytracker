package com.dailytracker.brain;

import com.dailytracker.user.User;

/**
 * An entity that feeds the user's Second Brain. Every create/update/delete of an
 * implementing entity is mirrored into a {@link Thought} by {@link BrainSourceListener}.
 *
 * <p>Method names deliberately avoid the {@code get}/{@code is} prefixes so Jackson
 * does not serialize them into the entity's REST representation.
 */
public interface BrainSource {

    Long getId();

    User getOwner();

    BrainSourceType brainType();

    String brainTitle();

    /** Body text that is shown in the brain and embedded for similarity. */
    String brainText();

    /** Comma-separated tags, or null. */
    String brainTags();

    /** 0..1 — how important the item is on its own (pinned, favorite, active goal, …). */
    double brainSalience();

    /** Joins non-blank parts with blank lines; used by implementations to build {@link #brainText()}. */
    static String join(String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p == null || p.isBlank()) continue;
            if (!sb.isEmpty()) sb.append("\n\n");
            sb.append(p.trim());
        }
        return sb.toString();
    }
}
