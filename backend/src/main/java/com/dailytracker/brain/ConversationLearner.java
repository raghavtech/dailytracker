package com.dailytracker.brain;

import com.dailytracker.brain.BrainDtos.FocusDto;
import com.dailytracker.brain.BrainDtos.SelfFactItem;
import com.dailytracker.user.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;

/**
 * The brain learns from talking, not only from brain dumps: after each exchange it
 * pulls out what the person told it that is worth keeping, and either encodes a new
 * thought or strengthens the one that already says it. Everything it keeps is tagged
 * {@code learned}, so it is easy to see in the sky and to forget again.
 */
@Service
public class ConversationLearner {

    private static final Logger log = LoggerFactory.getLogger(ConversationLearner.class);

    /** Above this similarity to an existing thought, the exchange is a reminder of it, not a new memory. */
    private static final double SAME_THOUGHT = 0.84;
    private static final int MAX_NEW = 4;

    private static final String SYSTEM = """
            You listen to one exchange between a person and their second brain, and pick out what is worth \
            remembering from what THEY said. Keep only durable, specific things: decisions, plans, events, \
            preferences, facts about their life or work, things they want to remember.
            Ignore small talk, questions, anything the brain itself said, and anything already obvious from \
            the thoughts listed as known. Never invent detail. Most exchanges yield nothing — return empty lists then.
            thoughts: at most 4 items, each a title of up to 10 words written the way they'd say it, plus text \
            with the specifics they gave (may be empty).
            selfFacts: durable facts about THEMSELF — name, age, where they live, work, family, health, strong \
            preferences, routines, values — as short first-person statements ("I'm learning alto saxophone"), each \
            with a category: IDENTITY, PLACE, WORK, FAMILY, HEALTH, PREFERENCE, ROUTINE, VALUES or OTHER. \
            A fact about themself goes only in selfFacts, not in thoughts.""";

    /** What one exchange did to the brain, for the caller to show live. */
    public record Learned(List<FocusDto> created, List<FocusDto> reinforced, int facts) {

        static final Learned NOTHING = new Learned(List.of(), List.of(), 0);

        public boolean isEmpty() {
            return created.isEmpty() && reinforced.isEmpty() && facts == 0;
        }
    }

    /** What the model returns: new thoughts, plus facts about the person. */
    public record ChatLearning(List<LearnedThought> thoughts, List<SelfFactItem> selfFacts) {
    }

    public record LearnedThought(String title, String text) {
    }

    private final LlmService llm;
    private final BrainSettingsStore settings;
    private final EmbeddingService embeddings;
    private final BrainIndex index;
    private final BrainIngestService ingest;
    private final ThoughtRepository thoughts;
    private final ActivationEngine activation;
    private final SelfService self;
    private final Executor brainExecutor;

    public ConversationLearner(LlmService llm, BrainSettingsStore settings, EmbeddingService embeddings, BrainIndex index,
                               BrainIngestService ingest, ThoughtRepository thoughts, ActivationEngine activation,
                               SelfService self, @Qualifier("brainExecutor") Executor brainExecutor) {
        this.llm = llm;
        this.settings = settings;
        this.embeddings = embeddings;
        this.index = index;
        this.ingest = ingest;
        this.thoughts = thoughts;
        this.activation = activation;
        this.self = self;
        this.brainExecutor = brainExecutor;
    }

    /**
     * Learns from one question and answer. Needs a model — without one the brain still
     * strengthens and wires what the question recalled, but cannot judge what is new.
     */
    public Learned learn(User me, String question, String answer) {
        BrainSettings s = settings.get(me.getId());
        if (question == null || question.isBlank() || !llm.enabled(s)) return Learned.NOTHING;
        ChatLearning learning;
        try {
            learning = llm.generate(s, SYSTEM, prompt(me, question, answer), ChatLearning.class);
        } catch (Exception e) {
            log.debug("Nothing learned from this exchange: {}", e.toString());
            return Learned.NOTHING;
        }
        if (learning == null) return Learned.NOTHING;

        List<FocusDto> created = new ArrayList<>(), reinforced = new ArrayList<>();
        for (LearnedThought t : clean(learning.thoughts())) {
            keep(me, t, created, reinforced);
        }
        int facts = 0;
        for (SelfFactItem f : learning.selfFacts() == null ? List.<SelfFactItem>of() : learning.selfFacts()) {
            if (f == null || f.statement() == null || f.statement().isBlank()) continue;
            String category = SelfService.normalizeCategory(f.category());
            if ("OTHER".equals(category)) category = SelfService.guessCategory(f.statement());
            self.remember(me.getId(), category, f.statement().trim(), "LEARNED");
            facts++;
            if (facts >= 6) break;
        }
        return new Learned(created, reinforced, facts);
    }

    /** Encodes the thought, unless the brain already holds it — then that memory is recalled instead. */
    private void keep(User me, LearnedThought item, List<FocusDto> created, List<FocusDto> reinforced) {
        Long uid = me.getId();
        String text = item.text() == null ? "" : item.text().trim();
        float[] vector = embeddings.embed(item.title() + ". " + text);
        List<BrainIndex.Hit> near = index.nearest(uid, vector, 1, SAME_THOUGHT, null);
        if (!near.isEmpty()) {
            Thought existing = thoughts.findByOwnerIdAndIdIn(uid, List.of(near.get(0).id())).stream().findFirst().orElse(null);
            if (existing != null) {
                activation.activate(uid, existing.getId(), 1.0, ActivationEngine.Cause.USER);
                reinforced.add(new FocusDto(existing.getId(), existing.getTitle(), existing.getSourceType(), 1.0, existing.getRegionId()));
                return;
            }
        }
        Thought t = onBrainThread(() -> ingest.capture(uid, item.title(), text, "learned"));
        if (t != null) created.add(new FocusDto(t.getId(), t.getTitle(), t.getSourceType(), 1.0, t.getRegionId()));
    }

    private String prompt(User me, String question, String answer) {
        StringBuilder p = new StringBuilder();
        p.append("They said: ").append(question.trim()).append('\n');
        if (answer != null && !answer.isBlank()) p.append("The brain answered: ").append(answer.trim()).append('\n');
        List<BrainIndex.Hit> near = index.nearest(me.getId(), embeddings.embed(question), 6, 0.3, null);
        if (!near.isEmpty()) {
            List<Thought> known = thoughts.findByOwnerIdAndIdIn(me.getId(), near.stream().map(BrainIndex.Hit::id).toList());
            p.append("\nAlready known (do not repeat these):\n");
            known.forEach(t -> p.append("- ").append(t.getTitle()).append('\n'));
        }
        return p.toString();
    }

    private List<LearnedThought> clean(List<LearnedThought> items) {
        if (items == null) return List.of();
        List<LearnedThought> out = new ArrayList<>();
        Set<String> seen = new java.util.HashSet<>();
        for (LearnedThought t : items) {
            if (t == null || t.title() == null || t.title().isBlank()) continue;
            String title = t.title().trim();
            if (!seen.add(title.toLowerCase(Locale.ROOT))) continue;
            out.add(new LearnedThought(title, t.text()));
            if (out.size() >= MAX_NEW) break;
        }
        return out;
    }

    /** Encoding touches the index and the graph, which only the brain thread may do. */
    private Thought onBrainThread(java.util.function.Supplier<Thought> work) {
        try {
            return CompletableFuture.supplyAsync(work, brainExecutor).join();
        } catch (Exception e) {
            log.warn("Could not encode a thought learned from chat: {}", e.toString());
            return null;
        }
    }
}
