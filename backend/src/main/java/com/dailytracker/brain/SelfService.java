package com.dailytracker.brain;

import com.dailytracker.common.ResourceNotFoundException;
import com.dailytracker.goal.Goal;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.todo.Todo;
import com.dailytracker.todo.TodoRepository;
import com.dailytracker.user.User;
import org.springframework.stereotype.Service;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The brain's model of its owner: facts they've told it about themselves, plus what
 * it always knows (today's date, their account name, what's due). Feeds every
 * conversation so the brain can answer "who am I?" or "what's on today?".
 */
@Service
public class SelfService {

    public static final List<String> CATEGORIES =
            List.of("IDENTITY", "PLACE", "WORK", "FAMILY", "HEALTH", "PREFERENCE", "ROUTINE", "VALUES", "OTHER");

    /** Statements this similar within a category describe the same thing; the newer one replaces the older. */
    private static final double SAME_FACT = 0.8;

    public record FactCandidate(String category, String statement) {
    }

    private final SelfFactRepository facts;
    private final EmbeddingService embeddings;
    private final TodoRepository todos;
    private final GoalRepository goals;

    public SelfService(SelfFactRepository facts, EmbeddingService embeddings, TodoRepository todos, GoalRepository goals) {
        this.facts = facts;
        this.embeddings = embeddings;
        this.todos = todos;
        this.goals = goals;
    }

    public List<SelfFact> list(Long ownerId) {
        return facts.findByOwnerIdOrderByCategoryAscUpdatedAtDesc(ownerId);
    }

    /** Adds a fact, or refreshes an existing one that says the same kind of thing. */
    public SelfFact remember(Long ownerId, String category, String statement, String source) {
        String cat = normalizeCategory(category);
        String text = clean(statement);
        float[] v = embeddings.embed(text);
        SelfFact target = null;
        double best = SAME_FACT;
        for (SelfFact f : list(ownerId)) {
            if (!f.getCategory().equals(cat) || f.getEmbedding() == null) continue;
            double sim = Vectors.dot(v, Vectors.fromBytes(f.getEmbedding()));
            if (sim >= best) {
                best = sim;
                target = f;
            }
        }
        if (target == null) {
            target = new SelfFact();
            target.setOwnerId(ownerId);
        }
        target.setCategory(cat);
        target.setStatement(text);
        target.setSource(source);
        target.setEmbedding(Vectors.toBytes(v));
        return facts.save(target);
    }

    public SelfFact update(Long ownerId, Long id, String category, String statement) {
        SelfFact f = owned(ownerId, id);
        f.setCategory(normalizeCategory(category));
        f.setStatement(clean(statement));
        f.setSource("MANUAL");
        f.setEmbedding(Vectors.toBytes(embeddings.embed(f.getStatement())));
        return facts.save(f);
    }

    public void forget(Long ownerId, Long id) {
        facts.delete(owned(ownerId, id));
    }

    /** Context block for any conversation with the brain. */
    public String context(User me, String timezone) {
        ZonedDateTime now = ZonedDateTime.now(zone(timezone));
        StringBuilder sb = new StringBuilder();
        sb.append("Right now it is ").append(now.format(DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy, h:mm a", Locale.ENGLISH)))
                .append(" (").append(now.getZone()).append(").\n");
        sb.append("You are the second brain of ").append(me.getDisplayNameOrUsername())
                .append(" (username ").append(me.getUsername()).append(").\n");
        List<SelfFact> known = list(me.getId());
        if (!known.isEmpty()) {
            sb.append("\nWhat they have told you about themselves:\n");
            known.forEach(f -> sb.append("- ").append(f.getStatement()).append('\n'));
        }
        LocalDate today = now.toLocalDate();
        List<Todo> due = todos.findByOwnerOrderByTargetDateAscCreatedAtDesc(me).stream()
                .filter(t -> t.getStatus() != Todo.Status.DONE && t.getTargetDate() != null && !t.getTargetDate().isAfter(today.plusDays(7)))
                .limit(10).toList();
        if (!due.isEmpty()) {
            sb.append("\nTheir open to-dos due within a week:\n");
            due.forEach(t -> sb.append("- ").append(t.getTitle()).append(" (due ").append(t.getTargetDate())
                    .append(t.getTargetDate().isBefore(today) ? ", overdue" : "").append(")\n"));
        }
        List<Goal> active = goals.findByOwnerAndStatusOrderByTargetDateAsc(me, Goal.Status.ACTIVE).stream().limit(6).toList();
        if (!active.isEmpty()) {
            sb.append("\nTheir active goals: ")
                    .append(String.join("; ", active.stream().map(g -> g.getTitle() + " (" + g.getProgress() + "%)").toList()))
                    .append('\n');
        }
        return sb.toString();
    }

    public ZonedDateTime now(String timezone) {
        return ZonedDateTime.now(zone(timezone));
    }

    // ----- Learning from speech without a model -----

    /** A short phrase, ending where punctuation or a new clause ("and…", "I…", "my…") begins. */
    private static final String UNTIL = "(.{2,60}?)(?=[.,;!?]|\\s+(?:and|but|so|also|because|oh|anyway|i|i'm|my)\\b|$)";
    private static final Map<Pattern, String> RULES = new LinkedHashMap<>();

    static {
        rule("\\bmy name is " + UNTIL, "IDENTITY", "My name is %s");
        rule("\\bcall me " + UNTIL, "IDENTITY", "Call me %s");
        rule("\\bi(?:'m| am) (\\d{1,3}) years? old\\b", "IDENTITY", "I am %s years old");
        rule("\\bmy birthday is " + UNTIL, "IDENTITY", "My birthday is %s");
        rule("\\bi live in " + UNTIL, "PLACE", "I live in %s");
        rule("\\bi(?:'m| am) from " + UNTIL, "PLACE", "I am from %s");
        rule("\\bi work (?:at|for) " + UNTIL, "WORK", "I work at %s");
        rule("\\bi work as " + UNTIL, "WORK", "I work as %s");
        rule("\\bmy job is " + UNTIL, "WORK", "My job is %s");
        rule("\\bmy (wife|husband|partner|son|daughter|mom|mother|dad|father|sister|brother|kids|children)(?:'s name)? (?:is|are) " + UNTIL,
                "FAMILY", "My %s is %s");
        rule("\\bi(?:'m| am) allergic to " + UNTIL, "HEALTH", "I am allergic to %s");
        rule("\\bmy favou?rite (\\w+) is " + UNTIL, "PREFERENCE", "My favorite %s is %s");
    }

    private static void rule(String regex, String category, String template) {
        RULES.put(Pattern.compile(regex, Pattern.CASE_INSENSITIVE), category + "|" + template);
    }

    /** Plain-rule extraction of self facts from a transcript (used when no model is enabled). */
    static List<FactCandidate> heuristic(String transcript) {
        List<FactCandidate> out = new ArrayList<>();
        Set<String> seen = new java.util.HashSet<>();
        for (Map.Entry<Pattern, String> r : RULES.entrySet()) {
            Matcher m = r.getKey().matcher(transcript);
            while (m.find()) {
                String[] catAndTemplate = r.getValue().split("\\|", 2);
                Object[] groups = new Object[m.groupCount()];
                for (int g = 1; g <= m.groupCount(); g++) groups[g - 1] = m.group(g).trim();
                String statement = String.format(catAndTemplate[1], groups);
                if (seen.add(statement.toLowerCase(Locale.ROOT))) out.add(new FactCandidate(catAndTemplate[0], statement));
            }
        }
        return out;
    }

    private static final Map<String, Pattern> CATEGORY_CUES = new LinkedHashMap<>();

    static {
        CATEGORY_CUES.put("IDENTITY", Pattern.compile("\\b(my name|call me|years old|birthday|born|pronouns|i turned)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("FAMILY", Pattern.compile("\\b(wife|husband|partner|son|daughter|kids?|children|mom|mother|dad|father|sister|brother|grand\\w+|aunt|uncle|cousin|friend)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("PLACE", Pattern.compile("\\b(i live|live in|i'm from|i am from|grew up|my home|hometown|moved to)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("WORK", Pattern.compile("\\b(work|job|career|company|boss|colleague|lab|office|profession)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("HEALTH", Pattern.compile("\\b(allerg\\w*|vegetarian|vegan|diet|medication|diabet\\w*|asthma|injur\\w*|health|sleep)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("ROUTINE", Pattern.compile("\\b(every (day|morning|night|week)|each (morning|day)|usually|routine|always .* before)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("PREFERENCE", Pattern.compile("\\b(love|like|enjoy|favou?rite|prefer|hate|can't stand)\\b", Pattern.CASE_INSENSITIVE));
        CATEGORY_CUES.put("VALUES", Pattern.compile("\\b(believe|value|matters most|important to me|principle)\\b", Pattern.CASE_INSENSITIVE));
    }

    /** Best-guess category for a statement when a model didn't give a useful one. */
    static String guessCategory(String statement) {
        for (Map.Entry<String, Pattern> cue : CATEGORY_CUES.entrySet()) {
            if (cue.getValue().matcher(statement).find()) return cue.getKey();
        }
        return "OTHER";
    }

    static String normalizeCategory(String category) {
        String c = category == null ? "" : category.trim().toUpperCase(Locale.ROOT);
        return CATEGORIES.contains(c) ? c : "OTHER";
    }

    private static String clean(String statement) {
        if (statement == null || statement.isBlank()) throw new IllegalArgumentException("A fact needs some words");
        String s = statement.trim();
        s = Character.toUpperCase(s.charAt(0)) + s.substring(1);
        return s.length() > 1000 ? s.substring(0, 1000) : s;
    }

    private SelfFact owned(Long ownerId, Long id) {
        return facts.findById(id).filter(f -> f.getOwnerId().equals(ownerId))
                .orElseThrow(() -> new ResourceNotFoundException("SelfFact", id));
    }

    private static ZoneId zone(String timezone) {
        try {
            return timezone == null || timezone.isBlank() ? ZoneId.systemDefault() : ZoneId.of(timezone);
        } catch (DateTimeException e) {
            return ZoneId.systemDefault();
        }
    }
}
