package com.dailytracker.article;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ArticleRepository extends JpaRepository<Article, Long> {

    List<Article> findByOwnerOrderByReadDateDescCreatedAtDesc(User owner);

    List<Article> findByOwnerAndFavoriteTrueOrderByReadDateDesc(User owner);

    Optional<Article> findFirstByOwnerAndUrl(User owner, String url);

    List<Article> findByOwnerAndCategoryIgnoreCase(User owner, String category);

    /** Distinct, non-blank categories used on this owner's bookmarks, alphabetically. */
    @Query("select distinct a.category from Article a where a.owner = :owner "
            + "and a.category is not null and a.category <> '' order by a.category")
    List<String> findDistinctCategories(@Param("owner") User owner);

    @Modifying
    @Query("update Article a set a.owner = :owner where a.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
