package com.dailytracker.video;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface VideoFolderRepository extends JpaRepository<VideoFolder, Long> {

    List<VideoFolder> findByOwnerOrderByNameAsc(User owner);

    Optional<VideoFolder> findByOwnerAndName(User owner, String name);
}
