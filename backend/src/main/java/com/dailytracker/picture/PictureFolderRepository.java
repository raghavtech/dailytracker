package com.dailytracker.picture;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PictureFolderRepository extends JpaRepository<PictureFolder, Long> {

    List<PictureFolder> findByOwnerOrderByNameAsc(User owner);

    Optional<PictureFolder> findByOwnerAndName(User owner, String name);
}
