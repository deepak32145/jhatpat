package com.jhatpat.commerce.common;

import com.jhatpat.commerce.catalog.Inventory;
import com.jhatpat.commerce.catalog.Product;
import com.jhatpat.commerce.catalog.Store;
import com.jhatpat.commerce.order.Order;
import com.jhatpat.commerce.order.OrderStatus;
import com.jhatpat.commerce.order.Route;
import java.time.Duration;
import org.bson.Document;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.domain.Sort.Direction;
import org.springframework.data.mongodb.MongoDatabaseFactory;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.CompoundIndexDefinition;
import org.springframework.data.mongodb.core.index.GeoSpatialIndexType;
import org.springframework.data.mongodb.core.index.GeospatialIndex;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.index.PartialIndexFilter;
import org.springframework.data.mongodb.core.query.Criteria;
import jakarta.annotation.PostConstruct;

@Configuration
class MongoSetup {
    @Bean
    MongoTransactionManager transactionManager(MongoDatabaseFactory factory) {
        return new MongoTransactionManager(factory);
    }

    /** Indexes, including the unique ones that business rules depend on. Creation is idempotent. */
    @Configuration
    static class Indexes {
        private final MongoTemplate mongo;

        Indexes(MongoTemplate mongo) {
            this.mongo = mongo;
        }

        @PostConstruct
        void create() {
            mongo.indexOps(Store.class)
                    .createIndex(new GeospatialIndex("location").typed(GeoSpatialIndexType.GEO_2DSPHERE));

            var products = mongo.indexOps(Product.class);
            products.createIndex(new Index("categoryId", Direction.ASC));
            products.createIndex(new Index("searchTokens", Direction.ASC));

            mongo.indexOps(Inventory.class)
                    .createIndex(new CompoundIndexDefinition(new Document("productId", 1).append("storeId", 1)).unique());

            mongo.indexOps(Route.class).createIndex(new Index("createdAt", Direction.ASC).expire(Duration.ofDays(2)));

            var orders = mongo.indexOps(Order.class);
            orders.createIndex(new Index("number", Direction.ASC).unique());
            orders.createIndex(new CompoundIndexDefinition(
                    new Document("customerId", 1).append("idempotencyKey", 1)).unique());
            orders.createIndex(new CompoundIndexDefinition(new Document("customerId", 1).append("createdAt", -1)));
            orders.createIndex(new CompoundIndexDefinition(new Document("status", 1).append("createdAt", 1)));
            orders.createIndex(new Index("createdAt", Direction.DESC));
            orders.createIndex(new Index("payment.gatewayOrderId", Direction.ASC).sparse());
            orders.createIndex(new Index("payment.status", Direction.ASC));
            orders.createIndex(new CompoundIndexDefinition(new Document("riderId", 1).append("riderPay.at", -1)));
            // One order at a time per rider, from accepting to delivery, enforced by the database.
            orders.createIndex(new Index("riderId", Direction.ASC)
                    .named("one_open_order_per_rider")
                    .unique()
                    .partial(PartialIndexFilter.of(Criteria.where("riderId").exists(true)
                            .and("status").in(OrderStatus.WITH_RIDER.stream().map(Enum::name).sorted().toList()))));
            // Its predecessor, from when riders accepted an order only at the store.
            if (orders.getIndexInfo().stream().anyMatch(i -> i.getName().equals("one_active_delivery_per_rider"))) {
                orders.dropIndex("one_active_delivery_per_rider");
            }
        }
    }
}
