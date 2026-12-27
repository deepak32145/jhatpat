package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.bson.Document;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce/admin")
class AdminOrderController {
    private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    private final OrderService orders;
    private final MongoTemplate mongo;

    AdminOrderController(OrderService orders, MongoTemplate mongo) {
        this.orders = orders;
        this.mongo = mongo;
    }

    record StatusInput(@NotNull OrderStatus status) {}

    record Summary(Map<OrderStatus, Long> today, long deliveredValue) {}

    /** Live orders come oldest first, because those are the most urgent; finished ones newest first. */
    @GetMapping("/orders")
    List<OrderView> list(@RequestParam Set<OrderStatus> status, @RequestParam(required = false) String storeId) {
        var criteria = Criteria.where("status").in(status);
        if (storeId != null) criteria = criteria.and("store._id").is(storeId);
        boolean finished = Set.of(OrderStatus.DELIVERED, OrderStatus.CANCELLED).containsAll(status);
        var sort = Sort.by(finished ? Sort.Direction.DESC : Sort.Direction.ASC, "createdAt");
        return mongo.find(Query.query(criteria).with(sort).limit(100), Order.class).stream()
                .map(OrderView::forStaff)
                .toList();
    }

    @PostMapping("/orders/{id}/status")
    OrderView move(@PathVariable String id, @Valid @RequestBody StatusInput in) {
        return OrderView.forStaff(switch (in.status()) {
            case PACKING, READY -> orders.advance(id, in.status());
            case DELIVERED -> orders.complete(id);
            case CANCELLED -> orders.cancel(id, "Cancelled by the store.", OrderStatus.ADMIN_CAN_CANCEL);
            default -> throw ApiException.badRequest("BAD_STATUS", "An order cannot be moved to this status by hand.");
        });
    }

    @GetMapping("/summary")
    Summary summary() {
        var midnight = LocalDate.now(INDIA).atStartOfDay(INDIA).toInstant();
        record Row(OrderStatus id, long count, long value) {}
        var rows = mongo.aggregate(Aggregation.newAggregation(
                        Aggregation.match(Criteria.where("createdAt").gte(midnight)),
                        Aggregation.stage(Document.parse(
                                "{$group: {_id: '$status', count: {$sum: 1}, value: {$sum: '$bill.total'}}}"))),
                Order.class, Row.class).getMappedResults();
        var counts = rows.stream().collect(Collectors.toMap(Row::id, Row::count));
        Arrays.stream(OrderStatus.values()).forEach(s -> counts.putIfAbsent(s, 0L));
        long value = rows.stream().filter(r -> r.id() == OrderStatus.DELIVERED).mapToLong(Row::value).sum();
        return new Summary(counts, value);
    }
}
