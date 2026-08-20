package com.dailytracker.picture;

import com.dailytracker.user.User;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface PictureRepository extends JpaRepository<Picture, Long> {

    Page<Picture> findByOwnerOrderByCreatedAtDesc(User owner, Pageable pageable);

    List<Picture> findByOwner(User owner);

    /** Bytes on disk per owner: {@code [ownerId, totalSize]} rows, for the admin view. */
    @Query("select p.owner.id, coalesce(sum(p.size), 0) from Picture p where p.owner is not null group by p.owner.id")
    List<Object[]> sumSizeByOwner();

    /** Item count per owner: {@code [ownerId, count]} rows, for the admin view. */
    @Query("select p.owner.id, count(p) from Picture p where p.owner is not null group by p.owner.id")
    List<Object[]> countByOwnerGrouped();

    /** All of the owner's unfiled pictures (used by auto-organize). */
    List<Picture> findByOwnerAndFolderIdIsNull(User owner);

    Page<Picture> findByOwnerAndFolderIdOrderByCreatedAtDesc(User owner, Long folderId, Pageable pageable);

    Page<Picture> findByOwnerAndFolderIdIsNullOrderByCreatedAtDesc(User owner, Pageable pageable);

    long countByOwner(User owner);

    long countByOwnerAndFolderId(User owner, Long folderId);

    long countByOwnerAndFolderIdIsNull(User owner);

    @Modifying
    @Query("update Picture p set p.owner = :owner where p.owner is null")
    void claimOrphans(@Param("owner") User owner);

    /** Unfile every picture in a folder (used when the folder is deleted). */
    @Modifying
    @Query("update Picture p set p.folderId = null where p.owner = :owner and p.folderId = :folderId")
    void clearFolder(@Param("owner") User owner, @Param("folderId") Long folderId);
}
