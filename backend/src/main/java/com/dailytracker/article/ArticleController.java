package com.dailytracker.article;

import com.dailytracker.common.DuplicateResourceException;
import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;

@RestController
@RequestMapping("/api/articles")
public class ArticleController {

    /** Stable starter taxonomy, kept in sync with the web app's suggestions. */
    private static final List<String> SUGGESTED_CATEGORIES = List.of(
            "Inference & Serving",
            "Performance & Profiling",
            "Accelerators",
            "Correctness & Evals",
            "Reliability & Systems",
            "Career",
            "General / Reading");

    private final ArticleRepository repository;

    public ArticleController(ArticleRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Article> list(@AuthenticationPrincipal User me,
                              @RequestParam(required = false, defaultValue = "false") boolean favorites) {
        return favorites
                ? repository.findByOwnerAndFavoriteTrueOrderByReadDateDesc(me)
                : repository.findByOwnerOrderByReadDateDescCreatedAtDesc(me);
    }

    /** Available categories for saving a bookmark: starter taxonomy first, then any others in use. */
    @GetMapping("/categories")
    public List<String> categories(@AuthenticationPrincipal User me) {
        LinkedHashSet<String> merged = new LinkedHashSet<>(SUGGESTED_CATEGORIES);
        merged.addAll(repository.findDistinctCategories(me));
        return List.copyOf(merged);
    }

    @GetMapping("/{id}")
    public Article get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Article", id);
    }

    @PostMapping
    public ResponseEntity<Article> create(@AuthenticationPrincipal User me,
                                          @Valid @RequestBody Article article) {
        // Don't create a duplicate bookmark: reuse an existing one with the same URL.
        if (article.getUrl() != null) {
            Optional<Article> existing = repository.findFirstByOwnerAndUrl(me, article.getUrl().trim());
            if (existing.isPresent()) {
                return ResponseEntity.ok(existing.get());
            }
        }
        article.setId(null);
        article.setOwner(me);
        if (article.getUrl() != null) {
            article.setUrl(article.getUrl().trim());
        }
        normalizeTitle(article);
        Article saved = repository.save(article);
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    @PutMapping("/{id}")
    public Article update(@AuthenticationPrincipal User me, @PathVariable Long id,
                          @Valid @RequestBody Article input) {
        Article existing = Ownership.requireOwned(repository.findById(id), me, "Article", id);
        String url = input.getUrl() == null ? null : input.getUrl().trim();
        // Don't let an update turn this bookmark into a duplicate of a different one.
        if (url != null) {
            repository.findFirstByOwnerAndUrl(me, url).ifPresent(other -> {
                if (!other.getId().equals(id)) {
                    throw new DuplicateResourceException(
                            "A bookmark with URL " + url + " already exists");
                }
            });
        }
        existing.setTitle(input.getTitle());
        existing.setUrl(url);
        existing.setSource(input.getSource());
        existing.setCategory(input.getCategory());
        existing.setNotes(input.getNotes());
        existing.setTags(input.getTags());
        existing.setReadDate(input.getReadDate());
        existing.setFavorite(input.isFavorite());
        normalizeTitle(existing);
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Article existing = Ownership.requireOwned(repository.findById(id), me, "Article", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }

    /** Falls back to a readable title (the URL's host) when none was supplied. */
    private void normalizeTitle(Article article) {
        if (article.getTitle() == null || article.getTitle().isBlank()) {
            article.setTitle(deriveTitleFromUrl(article.getUrl()));
        }
    }

    private String deriveTitleFromUrl(String url) {
        if (url == null || url.isBlank()) {
            return "Untitled link";
        }
        try {
            String host = URI.create(url.trim()).getHost();
            if (host != null && !host.isBlank()) {
                return host.startsWith("www.") ? host.substring(4) : host;
            }
        } catch (IllegalArgumentException ignored) {
            // fall through to returning the raw URL
        }
        return url.trim();
    }
}
