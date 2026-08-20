package com.dailytracker.activity;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;

public interface ActivityRepository extends JpaRepository<Activity, Long> {

    List<Activity> findByOwnerAndActivityDateOrderByCreatedAtDesc(User owner, LocalDate activityDate);

    List<Activity> findByOwnerOrderByActivityDateDescCreatedAtDesc(User owner);

    @Modifying
    @Query("update Activity a set a.owner = :owner where a.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
