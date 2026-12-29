package com.jhatpat.commerce.catalog;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.bson.Document;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationOperation;
import org.springframework.data.mongodb.core.geo.GeoJsonPoint;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class CatalogService {
    /** The most of one item a customer may order, and the largest stock figure shown in public. */
    public static final int MAX_PER_ITEM = 10;
    private static final int PER_HOME_SECTION = 10;

    private final MongoTemplate mongo;
    private final boolean anywhere;

    CatalogService(MongoTemplate mongo, AppProperties app) {
        this.mongo = mongo;
        this.anywhere = app.deliverAnywhere();
    }

    /** {@code price} and {@code mrp} are null when the store does not stock the product (admin listing only). */
    public record Item(
            String id, String name, String brand, String categoryId, String unit, String description,
            String emoji, String imageUrl, boolean active, Long price, Long mrp, int available) {

        Item publicView() {
            return new Item(id, name, brand, categoryId, unit, description, emoji, imageUrl, active, price, mrp,
                    Math.min(available, MAX_PER_ITEM));
        }
    }

    public record Page(List<Item> items, boolean hasMore) {}

    public record Section(String categoryId, List<Item> items) {}

    public record Serviceable(Store store, int etaMinutes) {}

    public List<Store> stores() {
        return mongo.find(Query.query(Criteria.where("active").is(true)).with(Sort.by("city", "name")), Store.class);
    }

    public Store store(String id) {
        Store store = mongo.findById(id, Store.class);
        if (store == null || !store.active()) throw ApiException.notFound("Store not found.");
        return store;
    }

    public boolean deliversAnywhere() {
        return anywhere;
    }

    public boolean serves(Store store, double lat, double lng) {
        return store.active() && (anywhere || store.serves(lat, lng));
    }

    public Serviceable nearest(double lat, double lng) {
        // The closest store may have a small radius, so a few candidates are considered.
        var query = Query.query(Criteria.where("location").nearSphere(new GeoJsonPoint(lng, lat))
                .and("active").is(true)).limit(5);
        return mongo.find(query, Store.class).stream()
                .filter(s -> serves(s, lat, lng))
                .findFirst()
                .map(s -> new Serviceable(s, s.etaMinutes(lat, lng)))
                .orElseThrow(() -> new ApiException(
                        HttpStatus.NOT_FOUND, "NOT_SERVICEABLE", "We do not deliver to this location yet."));
    }

    /** {@code itemsInStock} counts products, not pieces. */
    public record StoreNear(Store store, double meters, int etaMinutes, boolean serves, long itemsInStock) {}

    /** Every open store, closest first, for the customer to choose from. */
    public List<StoreNear> storesNear(double lat, double lng) {
        var inStock = itemsInStock();
        return stores().stream()
                .map(s -> new StoreNear(s, s.metersTo(lat, lng), s.etaMinutes(lat, lng), serves(s, lat, lng),
                        inStock.getOrDefault(s.id(), 0L)))
                .sorted(Comparator.comparingDouble(StoreNear::meters))
                .toList();
    }

    private Map<String, Long> itemsInStock() {
        record Row(String id, long count) {}
        var hidden = mongo.findDistinct(Query.query(Criteria.where("active").is(false)), "_id", Product.class, String.class);
        return mongo.aggregate(Aggregation.newAggregation(
                        Aggregation.match(Criteria.where("available").gt(0).and("productId").nin(hidden)),
                        Aggregation.group("storeId").count().as("count")),
                Inventory.class, Row.class).getMappedResults().stream()
                .collect(Collectors.toMap(Row::id, Row::count));
    }

    public List<Category> categories() {
        return mongo.find(new Query().with(Sort.by("position")), Category.class);
    }

    public Page products(String storeId, String categoryId, String search, int page, int size) {
        var stages = matching(storeId, categoryId, search, true);
        stages.add(stage("{$sort: {inStock: -1, popularity: -1, _id: 1}}"));
        stages.add(Aggregation.skip((long) page * size));
        stages.add(Aggregation.limit(size + 1L));
        List<Item> found = run(stages);
        return new Page(found.stream().limit(size).map(Item::publicView).toList(), found.size() > size);
    }

    /** Every product with exact stock, including hidden ones and those the store does not carry. */
    public List<Item> inventory(String storeId, String search) {
        var stages = matching(storeId, null, search, false);
        stages.add(stage("{$sort: {categoryId: 1, name: 1}}"));
        stages.add(Aggregation.limit(500));
        return run(stages);
    }

    public Item product(String storeId, String productId) {
        return items(storeId, List.of(productId)).stream()
                .findFirst()
                .map(Item::publicView)
                .orElseThrow(() -> ApiException.notFound("This product is not available here."));
    }

    /** Exact stock for the given products; anything the store does not sell is left out. */
    public List<Item> items(String storeId, List<String> productIds) {
        var stages = new ArrayList<AggregationOperation>();
        stages.add(Aggregation.match(Criteria.where("_id").in(productIds).and("active").is(true)));
        stages.addAll(withStock(storeId, true));
        return run(stages);
    }

    public List<Section> home(String storeId) {
        var stages = matching(storeId, null, null, true);
        stages.add(stage("{$match: {available: {$gt: 0}}}"));
        stages.add(stage("{$sort: {popularity: -1, _id: 1}}"));
        stages.add(stage("{$group: {_id: '$categoryId', items: {$push: '$$ROOT'}}}"));
        stages.add(stage("{$project: {_id: 0, categoryId: '$_id', items: {$slice: ['$items', " + PER_HOME_SECTION + "]}}}"));
        record Row(String categoryId, List<Item> items) {}
        var rows = mongo.aggregate(Aggregation.newAggregation(stages), Product.class, Row.class).getMappedResults();
        return categories().stream()
                .flatMap(c -> rows.stream().filter(r -> r.categoryId().equals(c.id())))
                .map(r -> new Section(r.categoryId(), r.items().stream().map(Item::publicView).toList()))
                .toList();
    }

    private static List<AggregationOperation> matching(
            String storeId, String categoryId, String search, boolean stockedOnly) {
        var criteria = new ArrayList<Criteria>();
        criteria.add(stockedOnly ? Criteria.where("active").is(true) : new Criteria());
        if (categoryId != null) criteria.add(Criteria.where("categoryId").is(categoryId));
        if (search != null) {
            for (String token : Product.tokens(search)) {
                criteria.add(Criteria.where("searchTokens").regex("^" + Pattern.quote(token)));
            }
        }
        var stages = new ArrayList<AggregationOperation>();
        stages.add(Aggregation.match(new Criteria().andOperator(criteria)));
        stages.addAll(withStock(storeId, stockedOnly));
        return stages;
    }

    private static List<AggregationOperation> withStock(String storeId, boolean stockedOnly) {
        return List.of(
                Aggregation.stage(new Document("$lookup", new Document("from", "inventory")
                        .append("localField", "_id")
                        .append("foreignField", "productId")
                        .append("pipeline", List.of(new Document("$match", new Document("storeId", storeId))))
                        .append("as", "stock"))),
                stage("{$unwind: {path: '$stock', preserveNullAndEmptyArrays: " + !stockedOnly + "}}"),
                stage("""
                        {$set: {price: '$stock.price', mrp: '$stock.mrp', available: {$ifNull: ['$stock.available', 0]},
                                inStock: {$gt: ['$stock.available', 0]}}}"""),
                stage("{$unset: ['stock', 'searchTokens']}"));
    }

    private List<Item> run(List<AggregationOperation> stages) {
        return mongo.aggregate(Aggregation.newAggregation(stages), Product.class, Item.class).getMappedResults();
    }

    private static AggregationOperation stage(String json) {
        return Aggregation.stage(Document.parse(json));
    }
}
