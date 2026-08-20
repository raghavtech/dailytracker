package com.dailytracker.video;

import com.dailytracker.user.User;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface VideoRepository extends JpaRepository<Video, Long> {

    Page<Video> findByOwnerOrderByCreatedAtDesc(User owner, Pageable pageable);

    /** All of the owner's unfiled videos (used by auto-organize). */
    List<Video> findByOwnerAndFolderIdIsNull(User owner);

    /** All of the owner's videos (used by the transcode scan). */
    List<Video> findByOwner(User owner);

    /** Bytes on disk per owner: {@code [ownerId, totalSize]} rows, for the admin view. */
    @Query("select v.owner.id, coalesce(sum(v.size), 0) from Video v where v.owner is not null group by v.owner.id")
    List<Object[]> sumSizeByOwner();

    /** Item count per owner: {@code [ownerId, count]} rows, for the admin view. */
    @Query("select v.owner.id, count(v) from Video v where v.owner is not null group by v.owner.id")
    List<Object[]> countByOwnerGrouped();

    long countByOwnerAndTranscodeState(User owner, Video.TranscodeState state);

    Page<Video> findByOwnerAndFolderIdOrderByCreatedAtDesc(User owner, Long folderId, Pageable pageable);

    Page<Video> findByOwnerAndFolderIdIsNullOrderByCreatedAtDesc(User owner, Pageable pageable);

    long countByOwner(User owner);

    long countByOwnerAndFolderId(User owner, Long folderId);

    long countByOwnerAndFolderIdIsNull(User owner);

    /** Unfile every video in a folder (used when the folder is deleted). */
    @Modifying
    @Query("update Video v set v.folderId = null where v.owner = :owner and v.folderId = :folderId")
    void clearFolder(@Param("owner") User owner, @Param("folderId") Long folderId);
}
