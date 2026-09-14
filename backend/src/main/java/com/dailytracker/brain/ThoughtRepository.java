package com.dailytracker.brain;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ThoughtRepository extends JpaRepository<Thought, Long> {

    List<Thought> findByOwnerId(Long ownerId);

    List<Thought> findByOwnerIdAndIdIn(Long ownerId, Collection<Long> ids);

    Optional<Thought> findFirstByOwnerIdAndSourceTypeAndSourceId(Long ownerId, BrainSourceType type, Long sourceId);

    List<Thought> findByOwnerIdAndRegionId(Long ownerId, Long regionId);

    long countByOwnerId(Long ownerId);

    /** Just what the brain overview draws — no text or embedding. */
    record NodeRow(Long id, BrainSourceType sourceType, String title, Long regionId, double x, double y, double z,
                   double strength, double stability, Instant lastRecalledAt, Instant createdAt) {
        double retrievability(Instant now) {
            return Thought.retrievability(lastRecalledAt != null ? lastRecalledAt : createdAt, stability, now);
        }
    }

    @Query("select new com.dailytracker.brain.ThoughtRepository$NodeRow(t.id, t.sourceType, t.title, t.regionId, "
            + "t.x, t.y, t.z, t.strength, t.stability, t.lastRecalledAt, t.createdAt) from Thought t where t.owner.id = :ownerId")
    List<NodeRow> nodeRows(@Param("ownerId") Long ownerId);

    @Query("select distinct t.owner.id from Thought t")
    List<Long> findOwnerIds();

    @Query("select t from Thought t where t.owner.id = :ownerId and lower(t.title) like lower(concat('%', :q, '%'))")
    List<Thought> searchTitle(@Param("ownerId") Long ownerId, @Param("q") String q);
}
