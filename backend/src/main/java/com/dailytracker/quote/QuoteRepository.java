package com.dailytracker.quote;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface QuoteRepository extends JpaRepository<Quote, Long> {

    List<Quote> findByOwnerOrderByCreatedAtDesc(User owner);

    List<Quote> findByOwnerAndFavoriteTrueOrderByCreatedAtDesc(User owner);

    @Modifying
    @Query("update Quote q set q.owner = :owner where q.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
