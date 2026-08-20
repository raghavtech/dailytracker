package com.dailytracker.goal;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface GoalRepository extends JpaRepository<Goal, Long> {

    List<Goal> findByOwnerAndStatusOrderByTargetDateAsc(User owner, Goal.Status status);

    List<Goal> findByOwnerOrderByTargetDateAscCreatedAtDesc(User owner);

    @Modifying
    @Query("update Goal g set g.owner = :owner where g.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
