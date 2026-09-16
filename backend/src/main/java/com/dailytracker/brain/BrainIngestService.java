package com.dailytracker.brain;

import com.dailytracker.article.ArticleRepository;
import com.dailytracker.contact.ContactRepository;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.note.NoteRepository;
import com.dailytracker.todo.TodoRepository;
import com.dailytracker.user.User;
import com.dailytracker.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Turns source items into thoughts: on every change (via {@link BrainSourceListener}),
 * in bulk the first time a user opens their brain, and for quick-captured thoughts.
 * All work runs on the single brain thread.
 */
@Service
public class BrainIngestService {

    private static final Logger log = LoggerFactory.getLogger(BrainIngestService.class);

    /** Progress of a first-time backfill ("brain is forming"). */
    public record Forming(int done, int total) {
    }

    private final ThoughtRepository thoughts;
    private final SynapseRepository synapses;
    private final BrainGraph graph;
    private final UserRepository users;
    private final BrainLinker linker;
    private final BrainIndex index;
    private final ActivationEngine activation;
    private final BrainLog brainLog;
    private final SleepService sleep;
    private final Executor brainExecutor;
    private final NoteRepository notes;
    private final MemoryItemRepository memories;
    private final ArticleRepository articles;
    private final GoalRepository goals;
    private final TodoRepository todos;
    private final ContactRepository contacts;

    private final Map<Long, Forming> forming = new ConcurrentHashMap<>();

    public BrainIngestService(ThoughtRepository thoughts, SynapseRepository synapses, BrainGraph graph,
                              UserRepository users, BrainLinker linker, BrainIndex index, ActivationEngine activation,
                              BrainLog brainLog, SleepService sleep, @Qualifier("brainExecutor") Executor brainExecutor,
                              NoteRepository notes, MemoryItemRepository memories, ArticleRepository articles,
                              GoalRepository goals, TodoRepository todos, ContactRepository contacts) {
        this.thoughts = thoughts;
        this.synapses = synapses;
        this.graph = graph;
        this.users = users;
        this.linker = linker;
        this.index = index;
        this.activation = activation;
        this.brainLog = brainLog;
        this.sleep = sleep;
        this.brainExecutor = brainExecutor;
        this.notes = notes;
        this.memories = memories;
        this.articles = articles;
        this.goals = goals;
        this.todos = todos;
        this.contacts = contacts;
    }

    @Async("brainExecutor")
    @TransactionalEventListener(fallbackExecution = true)
    public void onSourceChanged(BrainSourceListener.BrainSourceEvent e) {
        // Until the brain has formed, the backfill will pick everything up.
        if (thoughts.countByOwnerId(e.ownerId()) == 0 || forming.containsKey(e.ownerId())) return;
        try {
            ingest(e, true);
        } catch (Exception ex) {
            log.warn("Brain ingest failed for {} {}: {}", e.type(), e.sourceId(), ex.toString());
        }
    }

    public Forming forming(Long ownerId) {
        return forming.get(ownerId);
    }

    /** Builds the brain from everything the user already has, then sleeps once to consolidate it. */
    public void startBackfill(Long ownerId) {
        startBackfill(ownerId, () -> { });
    }

    /** As {@link #startBackfill(Long)}, running {@code beforeSleep} on the brain thread between encoding and sleeping. */
    public void startBackfill(Long ownerId, Runnable beforeSleep) {
        if (forming.putIfAbsent(ownerId, new Forming(0, 0)) != null) return;
        brainExecutor.execute(() -> {
            try {
                User owner = users.findById(ownerId).orElseThrow();
                List<BrainSource> sources = new ArrayList<>();
                sources.addAll(notes.findByOwnerOrderByUpdatedAtDesc(owner));
                sources.addAll(memories.findByOwnerOrderByPinnedDescUpdatedAtDesc(owner));
                sources.addAll(articles.findByOwnerOrderByReadDateDescCreatedAtDesc(owner));
                sources.addAll(goals.findByOwnerOrderByTargetDateAscCreatedAtDesc(owner));
                sources.addAll(todos.findByOwnerOrderByTargetDateAscCreatedAtDesc(owner));
                sources.addAll(contacts.findByOwnerOrderByNameAsc(owner));
                AtomicInteger done = new AtomicInteger();
                forming.put(ownerId, new Forming(0, sources.size()));
                for (BrainSource s : sources) {
                    ingest(new BrainSourceListener.BrainSourceEvent(ownerId, s.brainType(), s.getId(), s.brainTitle(),
                            s.brainText(), s.brainTags(), s.brainSalience(), false), false);
                    forming.put(ownerId, new Forming(done.incrementAndGet(), sources.size()));
                }
                brainLog.log(ownerId, BrainEvent.Type.ENCODED, null, "Brain formed from " + sources.size() + " memories");
                beforeSleep.run();
                sleep.sleep(ownerId, true);
            } catch (Exception ex) {
                log.error("Brain backfill failed for user {}", ownerId, ex);
            } finally {
                forming.remove(ownerId);
            }
        });
    }

    /** Creates or refreshes the thought for one source item. Must run on the brain thread. */
    public Thought ingest(BrainSourceListener.BrainSourceEvent e, boolean activate) {
        Thought existing = thoughts.findFirstByOwnerIdAndSourceTypeAndSourceId(e.ownerId(), e.type(), e.sourceId()).orElse(null);
        if (e.removed()) {
            if (existing != null) forget(existing);
            return null;
        }
        String title = truncate(e.title() == null || e.title().isBlank() ? "(untitled)" : e.title(), 500);
        String text = truncate(e.text(), 8000);
        String hash = sha(title + "\n" + text + "\n" + e.tags());

        if (existing != null && hash.equals(existing.getContentHash())) {
            if (existing.getSalience() != e.salience()) {
                existing.setSalience(e.salience());
                thoughts.save(existing);
            }
            if (activate) activation.activate(e.ownerId(), existing.getId(), 1.0, ActivationEngine.Cause.USER);
            return existing;
        }

        boolean isNew = existing == null;
        Thought t = isNew ? newThought(e.ownerId(), e.type(), e.sourceId(), e.salience()) : existing;
        t.setTitle(title);
        t.setText(text);
        t.setTags(e.tags());
        t.setSalience(e.salience());
        linker.encode(t);
        t = thoughts.save(t);
        if (isNew) {
            BrainLayout.placeInHippocampus(t);
            t = thoughts.save(t);
        } else {
            index.remove(e.ownerId(), t.getId());
            graph.unlinkContentDerived(t.getId());
        }
        int links = linker.link(t);
        // Recorded only once linking finished, so a retried ingest re-links instead of skipping as "unchanged".
        t.setContentHash(hash);
        t = thoughts.save(t);
        if (activate) {
            brainLog.log(e.ownerId(), BrainEvent.Type.ENCODED, t.getId(),
                    (isNew ? "Encoded " : "Re-encoded ") + BrainLog.quote(title) + " · " + links + " links");
            activation.activate(e.ownerId(), t.getId(), 1.0, ActivationEngine.Cause.USER);
        }
        return t;
    }

    /** A thought typed straight into the brain. */
    public Thought capture(Long ownerId, String title, String text) {
        return capture(ownerId, title, text, null);
    }

    /** A thought typed straight into the brain, or picked up from a conversation ({@code tags} = "learned"). */
    public Thought capture(Long ownerId, String title, String text, String tags) {
        Thought t = newThought(ownerId, BrainSourceType.RAW, null, 0.5);
        t.setTitle(truncate(title, 500));
        t.setText(truncate(text, 8000));
        t.setTags(tags);
        t.setContentHash(sha(title + "\n" + text));
        linker.encode(t);
        t = thoughts.save(t);
        BrainLayout.placeInHippocampus(t);
        t = thoughts.save(t);
        int links = linker.link(t);
        brainLog.log(ownerId, BrainEvent.Type.ENCODED, t.getId(), "Captured " + BrainLog.quote(t.getTitle()) + " · " + links + " links");
        activation.activate(ownerId, t.getId(), 1.0, ActivationEngine.Cause.USER);
        return t;
    }

    public void forget(Thought t) {
        Long ownerId = t.getOwner().getId();
        synapses.deleteTouching(t.getId());
        index.remove(ownerId, t.getId());
        activation.forget(ownerId, t.getId());
        thoughts.delete(t);
        brainLog.log(ownerId, BrainEvent.Type.FORGOTTEN, null, "Forgot " + BrainLog.quote(t.getTitle()));
    }

    Thought newThought(Long ownerId, BrainSourceType type, Long sourceId, double salience) {
        Thought t = new Thought();
        t.setOwner(users.getReferenceById(ownerId));
        t.setSourceType(type);
        t.setSourceId(sourceId);
        t.setStrength(0.2 + 0.5 * salience);
        t.setStability(2 + 6 * salience);
        t.setLastRecalledAt(Instant.now());
        return t;
    }

    static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max - 1) + "…";
    }

    private static String sha(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            return Integer.toHexString(s.hashCode());
        }
    }
}
