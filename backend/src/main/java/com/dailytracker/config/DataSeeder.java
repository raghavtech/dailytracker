package com.dailytracker.config;

import com.dailytracker.activity.Activity;
import com.dailytracker.activity.ActivityRepository;
import com.dailytracker.article.Article;
import com.dailytracker.article.ArticleRepository;
import com.dailytracker.contact.Contact;
import com.dailytracker.contact.ContactRepository;
import com.dailytracker.goal.Goal;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItem;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.note.Note;
import com.dailytracker.note.NoteRepository;
import com.dailytracker.quote.Quote;
import com.dailytracker.quote.QuoteRepository;
import com.dailytracker.todo.Todo;
import com.dailytracker.todo.TodoRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.LocalDate;

/**
 * Populates a handful of example rows into any table that is still empty, so a
 * fresh install has something to look at. Each table is seeded independently and
 * only when empty, making this safe to run on every startup. Toggle with
 * {@code dailytracker.seed.enabled=false}.
 */
@Component
@ConditionalOnProperty(name = "dailytracker.seed.enabled", havingValue = "true", matchIfMissing = true)
public class DataSeeder implements CommandLineRunner {

    private final ActivityRepository activities;
    private final ArticleRepository articles;
    private final TodoRepository todos;
    private final GoalRepository goals;
    private final MemoryItemRepository memories;
    private final NoteRepository notes;
    private final QuoteRepository quotes;
    private final ContactRepository contacts;

    public DataSeeder(ActivityRepository activities, ArticleRepository articles,
                      TodoRepository todos, GoalRepository goals,
                      MemoryItemRepository memories, NoteRepository notes,
                      QuoteRepository quotes, ContactRepository contacts) {
        this.activities = activities;
        this.articles = articles;
        this.todos = todos;
        this.goals = goals;
        this.memories = memories;
        this.notes = notes;
        this.quotes = quotes;
        this.contacts = contacts;
    }

    @Override
    public void run(String... args) {
        LocalDate today = LocalDate.now();

        if (activities.count() == 0) {
            activities.save(activity("Morning run", "Health", today, 30, "5k around the park"));
            activities.save(activity("Deep work block", "Work", today, 90, "Shipped the tracker MVP"));
            activities.save(activity("Read before bed", "Learning", today.minusDays(1), 25, null));
        }

        if (todos.count() == 0) {
            todos.save(todo("Review pull requests", Todo.Horizon.SHORT_TERM, Todo.Priority.HIGH, today.plusDays(1)));
            todos.save(todo("Book dentist appointment", Todo.Horizon.SHORT_TERM, Todo.Priority.MEDIUM, today.plusDays(3)));
            todos.save(todo("Learn a new language", Todo.Horizon.LONG_TERM, Todo.Priority.LOW, today.plusMonths(6)));
        }

        if (goals.count() == 0) {
            goals.save(goal("Run a half marathon", "Health", today.plusMonths(4), 40));
            goals.save(goal("Read 24 books this year", "Learning", today.plusMonths(5), 65));
        }

        if (articles.count() == 0) {
            articles.save(article("The Art of Focus", "https://example.com/focus", "Blog",
                    "Great notes on deep work", "productivity,focus", today, true));
        }

        if (quotes.count() == 0) {
            quotes.save(quote("The secret of getting ahead is getting started.", "Mark Twain", true));
            quotes.save(quote("What gets measured gets managed.", "Peter Drucker", false));
            quotes.save(quote("Well done is better than well said.", "Benjamin Franklin", false));
        }

        if (memories.count() == 0) {
            memories.save(memory("Wifi password", "Stored securely in the password manager under 'Home'.", "home", true));
            memories.save(memory("Anniversary", "Plan something special in September.", "personal", false));
        }

        if (notes.count() == 0) {
            notes.save(note("Ideas backlog", "- Weekly review ritual\n- Automate expense tracking", "ideas"));
        }

        if (contacts.count() == 0) {
            contacts.save(contact("Alex Rivera", "alex@example.com", "Acme Corp", "Engineering Manager", "Mentor"));
            contacts.save(contact("Sam Chen", "sam@example.com", "Freelance", "Designer", "Colleague"));
        }
    }

    private Activity activity(String title, String category, LocalDate date, int minutes, String desc) {
        Activity a = new Activity();
        a.setTitle(title);
        a.setCategory(category);
        a.setActivityDate(date);
        a.setDurationMinutes(minutes);
        a.setDescription(desc);
        return a;
    }

    private Todo todo(String title, Todo.Horizon horizon, Todo.Priority priority, LocalDate target) {
        Todo t = new Todo();
        t.setTitle(title);
        t.setHorizon(horizon);
        t.setPriority(priority);
        t.setTargetDate(target);
        return t;
    }

    private Goal goal(String title, String category, LocalDate target, int progress) {
        Goal g = new Goal();
        g.setTitle(title);
        g.setCategory(category);
        g.setTargetDate(target);
        g.setProgress(progress);
        return g;
    }

    private Article article(String title, String url, String source, String notes,
                            String tags, LocalDate readDate, boolean favorite) {
        Article a = new Article();
        a.setTitle(title);
        a.setUrl(url);
        a.setSource(source);
        a.setNotes(notes);
        a.setTags(tags);
        a.setReadDate(readDate);
        a.setFavorite(favorite);
        return a;
    }

    private Quote quote(String text, String author, boolean favorite) {
        Quote q = new Quote();
        q.setText(text);
        q.setAuthor(author);
        q.setFavorite(favorite);
        return q;
    }

    private MemoryItem memory(String title, String content, String tags, boolean pinned) {
        MemoryItem m = new MemoryItem();
        m.setTitle(title);
        m.setContent(content);
        m.setTags(tags);
        m.setPinned(pinned);
        return m;
    }

    private Note note(String title, String content, String tags) {
        Note n = new Note();
        n.setTitle(title);
        n.setContent(content);
        n.setTags(tags);
        return n;
    }

    private Contact contact(String name, String email, String company, String role, String relationship) {
        Contact c = new Contact();
        c.setName(name);
        c.setEmail(email);
        c.setCompany(company);
        c.setRole(role);
        c.setRelationship(relationship);
        return c;
    }
}
