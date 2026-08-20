package com.dailytracker.file;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface StoredFileRepository extends JpaRepository<StoredFile, Long> {

    List<StoredFile> findByOwnerOrderByCreatedAtDesc(User owner);

    List<StoredFile> findByOwner(User owner);

    /** Bytes on disk per owner: {@code [ownerId, totalSize]} rows, for the admin view. */
    @Query("select f.owner.id, coalesce(sum(f.size), 0) from StoredFile f where f.owner is not null group by f.owner.id")
    List<Object[]> sumSizeByOwner();

    /** Item count per owner: {@code [ownerId, count]} rows, for the admin view. */
    @Query("select f.owner.id, count(f) from StoredFile f where f.owner is not null group by f.owner.id")
    List<Object[]> countByOwnerGrouped();

    @Modifying
    @Query("update StoredFile f set f.owner = :owner where f.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
