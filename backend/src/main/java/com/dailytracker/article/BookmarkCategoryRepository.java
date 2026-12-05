package com.dailytracker.article;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface BookmarkCategoryRepository extends JpaRepository<BookmarkCategory, Long> {

    List<BookmarkCategory> findByOwnerOrderByNameAsc(User owner);

    Optional<BookmarkCategory> findFirstByOwnerAndNameIgnoreCase(User owner, String name);
}
