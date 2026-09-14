package com.dailytracker.brain;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface BrainEventRepository extends JpaRepository<BrainEvent, Long> {

    List<BrainEvent> findTop40ByOwnerIdOrderByIdDesc(Long ownerId);

    List<BrainEvent> findTop40ByOwnerIdAndIdGreaterThanOrderByIdDesc(Long ownerId, Long afterId);

    /** Keeps only the newest {@code keep} events for a user. */
    @Modifying
    @Transactional
    @Query(value = "delete from brain_events where owner_id = :ownerId and id not in "
            + "(select id from brain_events where owner_id = :ownerId order by id desc limit :keep)",
            nativeQuery = true)
    void trim(@Param("ownerId") Long ownerId, @Param("keep") int keep);
}
