package com.dailytracker.todo;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface TodoRepository extends JpaRepository<Todo, Long> {

    List<Todo> findByOwnerAndHorizonOrderByTargetDateAscCreatedAtDesc(User owner, Todo.Horizon horizon);

    List<Todo> findByOwnerAndStatusOrderByTargetDateAsc(User owner, Todo.Status status);

    List<Todo> findByOwnerOrderByTargetDateAscCreatedAtDesc(User owner);

    @Modifying
    @Query("update Todo t set t.owner = :owner where t.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
