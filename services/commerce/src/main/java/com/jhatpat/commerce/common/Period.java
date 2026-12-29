package com.jhatpat.commerce.common;

import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.data.mongodb.core.query.Criteria;

/** Whole days in India, both included. A missing end is open. */
public record Period(LocalDate from, LocalDate to) {
    public static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    public static final Period EVER = new Period(null, null);

    public Period {
        if (from != null && to != null && from.isAfter(to)) {
            throw ApiException.badRequest("BAD_PERIOD", "The first day must not be after the last day.");
        }
    }

    public static Period today() {
        var today = LocalDate.now(INDIA);
        return new Period(today, today);
    }

    public Criteria limit(Criteria criteria, String field) {
        if (from == null && to == null) return criteria;
        var limited = criteria.and(field);
        if (from != null) limited = limited.gte(from.atStartOfDay(INDIA).toInstant());
        if (to != null) limited = limited.lt(to.plusDays(1).atStartOfDay(INDIA).toInstant());
        return limited;
    }
}
