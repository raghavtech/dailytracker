package com.dailytracker.brain;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** Encodes a thought (embedding) and wires it into the graph by meaning, shared tags and mentioned people. */
@Component
public class BrainLinker {

    /** Cosine threshold for a semantic link (MiniLM: related ≈ 0.45+, unrelated ≈ 0.05). */
    static final double SEMANTIC_MIN = 0.38;
    private static final int SEMANTIC_K = 8;
    /** Tags used by more thoughts than this are too generic to mean anything. */
    private static final int TAG_MAX_USES = 12;

    private final EmbeddingService embeddings;
    private final BrainIndex index;
    private final BrainGraph graph;
    private final ThoughtRepository thoughts;

    public BrainLinker(EmbeddingService embeddings, BrainIndex index, BrainGraph graph, ThoughtRepository thoughts) {
        this.embeddings = embeddings;
        this.index = index;
        this.graph = graph;
        this.thoughts = thoughts;
    }

    public void encode(Thought t) {
        t.setEmbedding(Vectors.toBytes(embeddings.embed(embeddingInput(t))));
    }

    static String embeddingInput(Thought t) {
        String text = t.getText() == null ? "" : t.getText();
        if (text.length() > 1500) text = text.substring(0, 1500);
        return (t.getTitle() == null ? "" : t.getTitle()) + ". " + text
                + (t.getTags() == null ? "" : "\nTags: " + t.getTags());
    }

    /** Creates SEMANTIC and ENTITY links for an already-saved, encoded thought. Returns how many links were made. */
    public int link(Thought t) {
        Long ownerId = t.getOwner().getId();
        index.put(t);
        int made = 0;

        float[] v = Vectors.fromBytes(t.getEmbedding());
        for (BrainIndex.Hit hit : index.nearest(ownerId, v, SEMANTIC_K, SEMANTIC_MIN, Set.of(t.getId()))) {
            double w = Math.max(0.15, Math.min(1, (hit.similarity() - 0.3) / 0.5));
            graph.link(ownerId, t.getId(), hit.id(), Synapse.Type.SEMANTIC, w,
                    Math.round(hit.similarity() * 100) + "% similar in meaning");
            made++;
        }

        // Shared tags.
        Set<String> tags = BrainIndex.tagSet(t.getTags());
        if (!tags.isEmpty()) {
            Map<String, Long> uses = index.entries(ownerId).stream()
                    .flatMap(e -> e.tags().stream()).filter(tags::contains)
                    .collect(Collectors.groupingBy(s -> s, Collectors.counting()));
            for (BrainIndex.Entry e : index.entries(ownerId)) {
                if (e.id().equals(t.getId())) continue;
                List<String> shared = e.tags().stream()
                        .filter(tags::contains).filter(tag -> uses.getOrDefault(tag, 0L) <= TAG_MAX_USES).sorted().toList();
                if (shared.isEmpty()) continue;
                graph.link(ownerId, t.getId(), e.id(), Synapse.Type.ENTITY,
                        Math.min(0.75, 0.4 + 0.12 * (shared.size() - 1)), "Shared tag: " + String.join(", ", shared));
                made++;
            }
        }

        // People: a contact's name appearing in another thought.
        if (t.getSourceType() == BrainSourceType.CONTACT && t.getTitle() != null && t.getTitle().trim().length() >= 4) {
            for (Thought other : thoughts.findByOwnerId(ownerId)) {
                if (!other.getId().equals(t.getId()) && mentions(other, t.getTitle())) {
                    graph.link(ownerId, t.getId(), other.getId(), Synapse.Type.ENTITY, 0.65, "Mentions " + t.getTitle().trim());
                    made++;
                }
            }
        } else {
            for (BrainIndex.Entry e : index.entries(ownerId)) {
                if (e.type() == BrainSourceType.CONTACT && e.title() != null && e.title().trim().length() >= 4
                        && mentions(t, e.title())) {
                    graph.link(ownerId, t.getId(), e.id(), Synapse.Type.ENTITY, 0.65, "Mentions " + e.title().trim());
                    made++;
                }
            }
        }
        return made;
    }

    private static boolean mentions(Thought t, String name) {
        String needle = name.trim().toLowerCase(Locale.ROOT);
        String hay = ((t.getTitle() == null ? "" : t.getTitle()) + " " + (t.getText() == null ? "" : t.getText()))
                .toLowerCase(Locale.ROOT);
        return hay.contains(needle);
    }
}
