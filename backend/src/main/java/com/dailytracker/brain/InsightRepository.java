package com.dailytracker.brain;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface InsightRepository extends JpaRepository<Insight, Long> {

    List<Insight> findByOwnerIdOrderByCreatedAtDesc(Long ownerId);

    Optional<Insight> findFirstByThoughtId(Long thoughtId);

    long countByOwnerIdAndStatus(Long ownerId, Insight.Status status);
}
