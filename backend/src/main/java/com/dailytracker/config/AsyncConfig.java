package com.dailytracker.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.Executor;

/** Enables @Async so long-running work (e.g. large deletes) runs off the request thread, plus @Scheduled jobs. */
@Configuration
@EnableAsync
@EnableScheduling
public class AsyncConfig {

    private static final Logger LOG = LoggerFactory.getLogger(AsyncConfig.class);

    @Bean(name = "jobExecutor")
    public Executor jobExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(4);
        executor.setQueueCapacity(50);
        executor.setThreadNamePrefix("dt-job-");
        executor.initialize();
        return executor;
    }

    /**
     * Second Brain work (embedding, linking, sleep, dreams). A single thread with an
     * unbounded queue: changes are applied strictly in order, bulk edits never get
     * rejected, and SQLite never sees concurrent brain writers.
     */
    @Bean(name = "brainExecutor")
    public Executor brainExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setThreadNamePrefix("dt-brain-");
        executor.setTaskDecorator(AsyncConfig::retryWhenDatabaseLocked);
        executor.initialize();
        return executor;
    }

    /** Streams conversational answers; kept apart so a slow model never blocks brain work or uploads. */
    @Bean(name = "chatExecutor")
    public Executor chatExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(4);
        executor.setQueueCapacity(20);
        executor.setThreadNamePrefix("dt-chat-");
        executor.initialize();
        return executor;
    }

    /**
     * Request threads also write (saving a note, a brain dump), and SQLite answers a
     * racing read-then-write transaction with "database is locked" instead of waiting.
     * Brain work is safe to re-run, so give it a few short retries.
     */
    static Runnable retryWhenDatabaseLocked(Runnable task) {
        return () -> {
            for (int attempt = 1; ; attempt++) {
                try {
                    task.run();
                    return;
                } catch (PessimisticLockingFailureException e) {
                    if (attempt >= 4) throw e;
                    LOG.warn("Brain task hit a locked database (attempt {}), retrying", attempt);
                    try {
                        Thread.sleep(200L * attempt);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
            }
        };
    }
}
