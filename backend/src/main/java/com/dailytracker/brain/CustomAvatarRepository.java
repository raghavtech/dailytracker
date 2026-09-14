package com.dailytracker.brain;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CustomAvatarRepository extends JpaRepository<CustomAvatar, Long> {

    List<CustomAvatar> findByOwnerOrderByCreatedAtAsc(User owner);
}
