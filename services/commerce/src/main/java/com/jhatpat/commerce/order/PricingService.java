package com.jhatpat.commerce.order;

import com.jhatpat.commerce.catalog.CatalogService;
import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.order.Order.Bill;
import com.jhatpat.commerce.order.Order.Line;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Service;

/** The only place where prices are worked out. The browser's figures are never trusted. */
@Service
public class PricingService {
    private final CatalogService catalog;
    private final MongoTemplate mongo;
    private final AppProperties.Pricing rules;

    PricingService(CatalogService catalog, MongoTemplate mongo, AppProperties app) {
        this.catalog = catalog;
        this.mongo = mongo;
        this.rules = app.pricing();
    }

    public record CartItem(
            @NotBlank @Size(max = 80) String productId,
            @NotNull @Min(1) @Max(CatalogService.MAX_PER_ITEM) Integer quantity) {}

    public record Cart(
            @NotBlank String storeId,
            @NotEmpty @Size(max = 50) List<@NotNull @Valid CartItem> items,
            @Size(max = 30) String couponCode) {}

    /** A cart line that cannot be fulfilled as asked; {@code available} is what the store can still give. */
    public record Shortage(String productId, int available) {}

    public record Quote(
            List<Line> lines, List<Shortage> shortages, Bill bill, String couponCode, String couponMessage,
            long freeDeliveryFrom) {}

    public Quote quote(Cart cart) {
        catalog.store(cart.storeId());
        var ids = cart.items().stream().map(CartItem::productId).toList();
        if (ids.stream().distinct().count() != ids.size()) {
            throw ApiException.badRequest("DUPLICATE_ITEM", "The cart lists the same item twice.");
        }
        var found = catalog.items(cart.storeId(), ids).stream()
                .collect(Collectors.toMap(CatalogService.Item::id, Function.identity()));

        var lines = new ArrayList<Line>();
        var shortages = new ArrayList<Shortage>();
        for (CartItem wanted : cart.items()) {
            var item = found.get(wanted.productId());
            int available = item == null ? 0 : Math.max(item.available(), 0);
            if (available < wanted.quantity()) shortages.add(new Shortage(wanted.productId(), available));
            int quantity = Math.min(available, wanted.quantity());
            if (quantity > 0) {
                lines.add(new Line(item.id(), item.name(), item.unit(), item.emoji(), item.imageUrl(),
                        item.price(), item.mrp(), quantity));
            }
        }

        long itemsTotal = lines.stream().mapToLong(l -> l.price() * l.quantity()).sum();
        long mrpTotal = lines.stream().mapToLong(l -> l.mrp() * l.quantity()).sum();

        long discount = 0;
        String applied = null;
        String message = null;
        if (cart.couponCode() != null && !cart.couponCode().isBlank()) {
            Coupon coupon = mongo.findById(cart.couponCode().trim().toUpperCase(Locale.ROOT), Coupon.class);
            if (coupon == null || !coupon.active()) {
                message = "This coupon is not valid.";
            } else if (itemsTotal < coupon.minItemsTotal()) {
                message = "Add items worth ₹%d more to use this coupon."
                        .formatted(Math.ceilDiv(coupon.minItemsTotal() - itemsTotal, 100L));
            } else {
                discount = coupon.discountOn(itemsTotal);
                applied = coupon.code();
                message = coupon.description();
            }
        }

        boolean empty = lines.isEmpty();
        long delivery = empty || itemsTotal >= rules.freeDeliveryFrom() ? 0 : rules.deliveryFee();
        long handling = empty ? 0 : rules.handlingFee();
        var bill = new Bill(mrpTotal, itemsTotal, discount, delivery, handling, itemsTotal - discount + delivery + handling);
        return new Quote(lines, shortages, bill, applied, message, rules.freeDeliveryFrom());
    }
}
