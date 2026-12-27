package com.jhatpat.commerce.common;

import com.mongodb.MongoException;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Runs work in a MongoDB transaction and retries it on write conflicts.
 *
 * <p>A document that is read and then written here cannot have changed in between: MongoDB would report a
 * conflict, and the whole block would run again on fresh data. The block must have no other side effects.
 */
@Component
public class Tx {
    private static final int MAX_TRIES = 12;
    private final TransactionTemplate template;

    Tx(PlatformTransactionManager manager) {
        this.template = new TransactionTemplate(manager);
    }

    public <T> T run(Supplier<T> work) {
        for (int attempt = 1; ; attempt++) {
            try {
                return template.execute(status -> work.get());
            } catch (RuntimeException e) {
                if (!isTransient(e)) throw e;
                if (attempt == MAX_TRIES) {
                    throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "BUSY", "We are very busy. Please try again.");
                }
                pause(attempt);
            }
        }
    }

    private static boolean isTransient(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof MongoException m && m.hasErrorLabel(MongoException.TRANSIENT_TRANSACTION_ERROR_LABEL)) return true;
        }
        return false;
    }

    private static void pause(int attempt) {
        try {
            Thread.sleep(ThreadLocalRandom.current().nextLong(5, 20L << Math.min(attempt, 5)));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }
}
