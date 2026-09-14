package com.dailytracker.brain;

import com.dailytracker.brain.BrainDtos.DumpItem;
import com.dailytracker.brain.BrainDtos.DumpPlan;
import com.dailytracker.brain.BrainDtos.DumpResult;
import com.dailytracker.brain.BrainDtos.ModelDump;
import com.dailytracker.brain.BrainDtos.SelfFactItem;
import com.dailytracker.goal.Goal;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItem;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.note.Note;
import com.dailytracker.note.NoteRepository;
import com.dailytracker.todo.Todo;
import com.dailytracker.todo.TodoRepository;
import com.dailytracker.user.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;

/**
 * Brain dumps: a spoken (or typed) ramble is organized into separate items the user
 * reviews, then saved — to-dos, notes, memories and goals into their own sections
 * (from where they flow into the brain) and loose thoughts straight into the brain.
 */
@Service
public class BrainDumpService {

    private static final Logger log = LoggerFactory.getLogger(BrainDumpService.class);
    private static final int MAX_TRANSCRIPT = 20_000;
    private static final Set<String> KINDS = Set.of("THOUGHT", "TODO", "NOTE", "MEMORY", "GOAL");
    private static final Pattern TODO_CUE = Pattern.compile(
            "\\b(i need to|i have to|i must|i should|remember to|don't forget to|dont forget to|need to|have to|gotta|todo|to do)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern GOAL_CUE = Pattern.compile(
            "\\b(my goal|i want to (become|get to|reach|learn|run|build|write)|by (the )?end of (the )?year|this year i)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern MEMORY_CUE = Pattern.compile(
            "\\b(i remember|remember when|back when|years ago|when i was|the day|last (summer|winter|year))\\b",
            Pattern.CASE_INSENSITIVE);

    /** Speech has no punctuation, so also split where a new item usually starts. */
    private static final Pattern SPLIT = Pattern.compile(
            "(?<=[.!?])\\s+|\\s+(?=(?:and also|also i|oh and|anyway|and then|another thing|my goal|i remember|"
                    + "i need to|i have to|i was thinking|i should|don't forget)\\b)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern FILLER = Pattern.compile(
            "^(?:(?:okay|ok|so|um+|uh+|like|oh|and|also|anyway|well|right)(?:[,\\s]+|$))+", Pattern.CASE_INSENSITIVE);

    private static final String SYSTEM = """
            You organize a person's spoken brain dump into separate items for their second brain. The text is a raw \
            speech transcript: it may lack punctuation, ramble, repeat itself or contain filler ("um", "like", "you know").
            Split it into distinct items — one idea, task, memory or goal each. Merge fragments about the same thing. \
            Drop filler and false starts, but never invent content.
            kind: TODO for something to do; GOAL for a longer-term aim; MEMORY for something that happened or must not be \
            forgotten (a fact, a password location, an experience); NOTE for substantial information or reasoning worth \
            keeping; THOUGHT for an idea, question, hunch or reflection.
            title: a clear line of at most 10 words, written as the person would (first person is fine; to-dos start with a verb).
            text: the relevant details in clean sentences, keeping their words and specifics; may be empty for simple to-dos.
            dueInDays: for TODO only, days from today if a time was mentioned (today = 0, tomorrow = 1, next week = 7); otherwise -1.
            selfFacts: separately, durable facts the speaker states about THEMSELF — name, age, birthday, where they live or \
            are from, work, family and close people, health, strong preferences, routines, values. Each is a short first-person \
            statement ("My name is Priya", "My daughter Asha is 7", "I'm vegetarian") — one fact per statement — with a \
            category: IDENTITY, PLACE, WORK, FAMILY, HEALTH, PREFERENCE, ROUTINE, VALUES or OTHER. Only what they actually \
            said; empty when there is none. A fact about themself goes ONLY in selfFacts, never also in items — unless there \
            is something to do about it, which becomes a TODO.""";

    private final LlmService llm;
    private final SelfService self;
    private final EmbeddingService embeddings;
    private final BrainSettingsStore settings;
    private final BrainIngestService ingest;
    private final Executor brainExecutor;
    private final TodoRepository todos;
    private final NoteRepository notes;
    private final MemoryItemRepository memories;
    private final GoalRepository goals;

    public BrainDumpService(LlmService llm, SelfService self, EmbeddingService embeddings, BrainSettingsStore settings, BrainIngestService ingest,
                            @Qualifier("brainExecutor") Executor brainExecutor, TodoRepository todos,
                            NoteRepository notes, MemoryItemRepository memories, GoalRepository goals) {
        this.llm = llm;
        this.self = self;
        this.embeddings = embeddings;
        this.settings = settings;
        this.ingest = ingest;
        this.brainExecutor = brainExecutor;
        this.todos = todos;
        this.notes = notes;
        this.memories = memories;
        this.goals = goals;
    }

    public DumpPlan organize(User me, String transcript) {
        String text = transcript == null ? "" : transcript.trim();
        if (text.isEmpty()) throw new IllegalArgumentException("Say something first");
        if (text.length() > MAX_TRANSCRIPT) text = text.substring(0, MAX_TRANSCRIPT);

        BrainSettings s = settings.get(me.getId());
        if (llm.enabled(s)) {
            try {
                ModelDump dump = llm.generate(s, SYSTEM, "Today is " + LocalDate.now() + ".\n\nTranscript:\n" + text, ModelDump.class);
                List<DumpItem> items = clean(dump.items());
                List<SelfFactItem> facts = mergeFacts(cleanFacts(dump.selfFacts()), heuristicFacts(text));
                items = withoutRestatedFacts(items, facts);
                if (!items.isEmpty() || !facts.isEmpty()) return new DumpPlan(items, facts, true);
            } catch (Exception e) {
                log.warn("Model could not organize brain dump, falling back to heuristics: {}", e.toString());
            }
        }
        return new DumpPlan(heuristic(text), heuristicFacts(text), false);
    }

    public DumpResult commit(User me, List<DumpItem> items, List<SelfFactItem> selfFacts) {
        int factCount = 0;
        for (SelfFactItem f : cleanFacts(selfFacts)) {
            self.remember(me.getId(), f.category(), f.statement(), "LEARNED");
            factCount++;
        }
        int thoughts = 0, todoCount = 0, noteCount = 0, memoryCount = 0, goalCount = 0;
        for (DumpItem item : clean(items)) {
            switch (item.kind()) {
                case "TODO" -> {
                    Todo t = new Todo();
                    t.setOwner(me);
                    t.setTitle(BrainIngestService.truncate(item.title(), 250));
                    t.setDescription(blankToNull(BrainIngestService.truncate(item.text(), 4000)));
                    if (item.dueInDays() >= 0) {
                        t.setTargetDate(LocalDate.now().plusDays(item.dueInDays()));
                        if (item.dueInDays() > 30) t.setHorizon(Todo.Horizon.LONG_TERM);
                    }
                    todos.save(t);
                    todoCount++;
                }
                case "NOTE" -> {
                    Note n = new Note();
                    n.setOwner(me);
                    n.setTitle(BrainIngestService.truncate(item.title(), 250));
                    n.setContent(BrainIngestService.truncate(item.text(), 16000));
                    n.setTags("brain-dump");
                    notes.save(n);
                    noteCount++;
                }
                case "MEMORY" -> {
                    MemoryItem m = new MemoryItem();
                    m.setOwner(me);
                    m.setTitle(BrainIngestService.truncate(item.title(), 250));
                    m.setContent(BrainIngestService.truncate(item.text(), 8000));
                    m.setTags("brain-dump");
                    memories.save(m);
                    memoryCount++;
                }
                case "GOAL" -> {
                    Goal g = new Goal();
                    g.setOwner(me);
                    g.setTitle(BrainIngestService.truncate(item.title(), 250));
                    g.setDescription(blankToNull(BrainIngestService.truncate(item.text(), 4000)));
                    goals.save(g);
                    goalCount++;
                }
                default -> {
                    String title = item.title(), body = item.text();
                    brainExecutor.execute(() -> ingest.capture(me.getId(), title, body));
                    thoughts++;
                }
            }
        }
        return new DumpResult(thoughts, todoCount, noteCount, memoryCount, goalCount, factCount);
    }

    /** Small models often repeat a self-fact as a memory or note too; keep it once, as a fact. To-dos stay. */
    private List<DumpItem> withoutRestatedFacts(List<DumpItem> items, List<SelfFactItem> facts) {
        if (facts.isEmpty()) return items;
        List<float[]> factVectors = new ArrayList<>(facts.stream().map(f -> embeddings.embed(f.statement())).toList());
        // A catch-all item ("Personal details") restates several facts at once.
        factVectors.add(embeddings.embed(String.join(". ", facts.stream().map(SelfFactItem::statement).toList())));
        return items.stream().filter(i -> {
            if ("TODO".equals(i.kind())) return true;
            float[] v = embeddings.embed(i.title() + ". " + i.text());
            return factVectors.stream().noneMatch(f -> Vectors.dot(v, f) >= 0.72);
        }).toList();
    }

    private static List<SelfFactItem> cleanFacts(List<SelfFactItem> facts) {
        if (facts == null) return List.of();
        return facts.stream()
                .filter(f -> f != null && f.statement() != null && !f.statement().isBlank())
                .map(f -> {
                    String category = SelfService.normalizeCategory(f.category());
                    if ("OTHER".equals(category)) category = SelfService.guessCategory(f.statement());
                    return new SelfFactItem(category, f.statement().trim());
                })
                .limit(20).toList();
    }

    /** Model facts first, plus anything the plain rules caught that the model missed. */
    private List<SelfFactItem> mergeFacts(List<SelfFactItem> fromModel, List<SelfFactItem> fromRules) {
        List<SelfFactItem> merged = new ArrayList<>(fromModel);
        List<float[]> seen = new ArrayList<>(fromModel.stream().map(f -> embeddings.embed(f.statement())).toList());
        for (SelfFactItem f : fromRules) {
            float[] v = embeddings.embed(f.statement());
            if (seen.stream().noneMatch(x -> Vectors.dot(v, x) >= 0.75)) {
                merged.add(f);
                seen.add(v);
            }
        }
        return merged;
    }

    private static List<SelfFactItem> heuristicFacts(String text) {
        return SelfService.heuristic(text).stream().map(f -> new SelfFactItem(f.category(), f.statement())).toList();
    }

    private static List<DumpItem> clean(List<DumpItem> items) {
        List<DumpItem> out = new ArrayList<>();
        if (items == null) return out;
        for (DumpItem i : items) {
            if (i == null || i.title() == null || i.title().isBlank()) continue;
            String kind = i.kind() == null ? "THOUGHT" : i.kind().trim().toUpperCase(Locale.ROOT);
            if (!KINDS.contains(kind)) kind = "THOUGHT";
            int due = "TODO".equals(kind) ? Math.max(-1, Math.min(3650, i.dueInDays())) : -1;
            out.add(new DumpItem(kind, i.title().trim(), i.text() == null ? "" : i.text().trim(), due));
            if (out.size() >= 40) break;
        }
        return out;
    }

    /** Without a model: split into sentences, merge fragments, and guess each kind from cue phrases. */
    static List<DumpItem> heuristic(String transcript) {
        String[] sentences = SPLIT.split(transcript.replaceAll("\\s+", " "));
        List<String> chunks = new ArrayList<>();
        for (String raw : sentences) {
            String sentence = FILLER.matcher(raw.trim()).replaceFirst("").trim();
            if (sentence.isEmpty()) continue;
            boolean fragment = sentence.split(" ").length < 6;
            if (fragment && !chunks.isEmpty()) chunks.set(chunks.size() - 1, chunks.get(chunks.size() - 1) + " " + sentence);
            else chunks.add(sentence);
        }
        List<DumpItem> items = new ArrayList<>();
        for (String chunk : chunks) {
            String kind = TODO_CUE.matcher(chunk).find() ? "TODO"
                    : GOAL_CUE.matcher(chunk).find() ? "GOAL"
                    : MEMORY_CUE.matcher(chunk).find() ? "MEMORY" : "THOUGHT";
            String lower = chunk.toLowerCase(Locale.ROOT);
            int due = !"TODO".equals(kind) ? -1 : lower.contains("today") || lower.contains("tonight") ? 0
                    : lower.contains("tomorrow") ? 1 : lower.contains("next week") ? 7 : -1;
            String[] words = chunk.replaceAll("[.!?]+$", "").split(" ");
            String title = String.join(" ", Arrays.copyOf(words, Math.min(10, words.length)))
                    + (words.length > 10 ? "…" : "");
            items.add(new DumpItem(kind, capitalize(title), words.length > 10 ? chunk : "", due));
        }
        return items;
    }

    private static String capitalize(String s) {
        return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
