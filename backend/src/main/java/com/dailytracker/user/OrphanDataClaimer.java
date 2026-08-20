package com.dailytracker.user;

import com.dailytracker.activity.ActivityRepository;
import com.dailytracker.article.ArticleRepository;
import com.dailytracker.contact.ContactRepository;
import com.dailytracker.file.StoredFileRepository;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.note.NoteRepository;
import com.dailytracker.picture.PictureRepository;
import com.dailytracker.quote.QuoteRepository;
import com.dailytracker.todo.TodoRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One-time migration helper: assigns all pre-existing rows that have no owner to
 * a user. Called for the very first account created, so the original single-user
 * data becomes that person's data.
 */
@Service
public class OrphanDataClaimer {

    private final ActivityRepository activities;
    private final ArticleRepository articles;
    private final TodoRepository todos;
    private final GoalRepository goals;
    private final MemoryItemRepository memories;
    private final NoteRepository notes;
    private final QuoteRepository quotes;
    private final ContactRepository contacts;
    private final StoredFileRepository files;
    private final PictureRepository pictures;

    public OrphanDataClaimer(ActivityRepository activities, ArticleRepository articles,
                             TodoRepository todos, GoalRepository goals,
                             MemoryItemRepository memories, NoteRepository notes,
                             QuoteRepository quotes, ContactRepository contacts,
                             StoredFileRepository files, PictureRepository pictures) {
        this.activities = activities;
        this.articles = articles;
        this.todos = todos;
        this.goals = goals;
        this.memories = memories;
        this.notes = notes;
        this.quotes = quotes;
        this.contacts = contacts;
        this.files = files;
        this.pictures = pictures;
    }

    @Transactional
    public void claimAll(User owner) {
        activities.claimOrphans(owner);
        articles.claimOrphans(owner);
        todos.claimOrphans(owner);
        goals.claimOrphans(owner);
        memories.claimOrphans(owner);
        notes.claimOrphans(owner);
        quotes.claimOrphans(owner);
        contacts.claimOrphans(owner);
        files.claimOrphans(owner);
        pictures.claimOrphans(owner);
    }
}
