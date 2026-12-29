package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.common.Period;
import java.time.Instant;
import java.util.List;
import org.bson.Document;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;

/** What a rider has delivered and earned. The pay itself is fixed by {@link OrderService#complete}. */
@Service
class EarningsService {
    private static final int PAGE = 20;

    private final MongoTemplate mongo;
    private final AppProperties.Pricing pricing;

    EarningsService(MongoTemplate mongo, AppProperties app) {
        this.mongo = mongo;
        this.pricing = app.pricing();
    }

    record Total(long deliveries, long meters, long amount) {}

    record Day(String date, long deliveries, long meters, long amount) {}

    /** {@code days} leaves out days without a delivery. */
    record Earnings(Total today, Total ever, Total period, List<Day> days, long perDelivery, long perKm) {}

    /** Without the customer's name, phone and door number, which a rider needs only during the delivery. */
    record Delivery(String id, String number, String storeName, String area, Instant at, long meters, long amount) {
        static Delivery of(Order o) {
            return new Delivery(o.id(), o.number(), o.store().name(), o.address().line2(),
                    o.riderPay().at(), o.riderPay().meters(), o.riderPay().amount());
        }
    }

    record Page(List<Delivery> deliveries, boolean hasMore) {}

    Earnings earnings(String riderId, Period period) {
        var days = days(riderId, period);
        return new Earnings(
                total(days(riderId, Period.today())), total(days(riderId, Period.EVER)), total(days), days,
                pricing.riderPerDelivery(), pricing.riderPerKm());
    }

    Page deliveries(String riderId, Period period, int page) {
        var found = mongo.find(Query.query(paid(riderId, period)).with(Sort.by("riderPay.at").descending())
                .skip((long) page * PAGE).limit(PAGE + 1), Order.class);
        return new Page(found.stream().limit(PAGE).map(Delivery::of).toList(), found.size() > PAGE);
    }

    private static Criteria paid(String riderId, Period period) {
        return period.limit(Criteria.where("riderId").is(riderId).and("riderPay.amount").exists(true), "riderPay.at");
    }

    private static Total total(List<Day> days) {
        return new Total(
                days.stream().mapToLong(Day::deliveries).sum(),
                days.stream().mapToLong(Day::meters).sum(),
                days.stream().mapToLong(Day::amount).sum());
    }

    private List<Day> days(String riderId, Period period) {
        return mongo.aggregate(Aggregation.newAggregation(
                        Aggregation.match(paid(riderId, period)),
                        Aggregation.stage(Document.parse("""
                                {$group: {
                                  _id: {$dateToString: {date: '$riderPay.at', format: '%%Y-%%m-%%d', timezone: '%s'}},
                                  deliveries: {$sum: 1}, meters: {$sum: '$riderPay.meters'}, amount: {$sum: '$riderPay.amount'}}}"""
                                .formatted(Period.INDIA.getId()))),
                        Aggregation.stage("{$sort: {_id: 1}}"),
                        Aggregation.stage("{$project: {_id: 0, date: '$_id', deliveries: 1, meters: 1, amount: 1}}")),
                Order.class, Day.class).getMappedResults();
    }
}
