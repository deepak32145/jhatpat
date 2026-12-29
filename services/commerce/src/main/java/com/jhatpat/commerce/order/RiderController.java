package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.common.Period;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce/rider")
class RiderController {
    private final OrderService orders;
    private final EarningsService earnings;
    private final boolean demoRide;

    RiderController(OrderService orders, EarningsService earnings, AppProperties app) {
        this.orders = orders;
        this.earnings = earnings;
        this.demoRide = app.demoRide();
    }

    /** Leaves out the customer's name, phone and door number until the rider accepts. */
    record Offer(String id, String number, OrderStatus status, String storeName, String area, int itemCount, long total,
            Order.PaymentMethod paymentMethod, Instant createdAt, long meters, long pay) {
        static Offer of(Order o, Order.RiderPay expected) {
            return new Offer(o.id(), o.number(), o.status(), o.store().name(), o.address().line2(),
                    o.items().stream().mapToInt(Order.Line::quantity).sum(), o.bill().total(), o.payment().method(),
                    o.createdAt(), expected.meters(), expected.amount());
        }
    }

    /** {@code cancelled} is the number of an order that the rider had accepted and that was just cancelled. */
    record Board(OrderView active, List<Offer> offers, String cancelled, boolean demoRide) {}

    record DeliverInput(@NotNull @Pattern(regexp = "\\d{4}") String code) {}

    record StartInput(
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double lat,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double lng) {}

    @GetMapping("/board")
    Board board(@AuthenticationPrincipal Jwt rider) {
        Order active = orders.activeFor(rider.getSubject());
        if (active != null) return new Board(OrderView.forStaff(active), List.of(), null, demoRide);
        Order cancelled = orders.justCancelledFor(rider.getSubject());
        return new Board(null, orders.withoutRider().stream().map(o -> Offer.of(o, orders.expectedPay(o))).toList(),
                cancelled == null ? null : cancelled.number(), demoRide);
    }

    @GetMapping("/earnings")
    EarningsService.Earnings earnings(
            @AuthenticationPrincipal Jwt rider,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to) {
        return earnings.earnings(rider.getSubject(), new Period(from, to));
    }

    @GetMapping("/deliveries")
    EarningsService.Page deliveries(
            @AuthenticationPrincipal Jwt rider,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(defaultValue = "0") int page) {
        return earnings.deliveries(rider.getSubject(), new Period(from, to), Math.clamp(page, 0, 1000));
    }

    @PostMapping("/orders/{id}/claim")
    OrderView claim(@AuthenticationPrincipal Jwt rider, @PathVariable String id) {
        return OrderView.forStaff(orders.claim(id, OrderController.actor(rider)));
    }

    @PostMapping("/orders/{id}/release")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void release(@AuthenticationPrincipal Jwt rider, @PathVariable String id) {
        orders.release(id, rider.getSubject());
    }

    /** On a demo ride the rider picks this place. Otherwise it is the phone's first position, and stays that. */
    @PutMapping("/orders/{id}/trip-start")
    OrderView startFrom(@AuthenticationPrincipal Jwt rider, @PathVariable String id, @Valid @RequestBody StartInput in) {
        return OrderView.forStaff(orders.startFrom(id, rider.getSubject(), new Route.Point(in.lat(), in.lng()), demoRide));
    }

    @PostMapping("/orders/{id}/at-store")
    OrderView arriveAtStore(@AuthenticationPrincipal Jwt rider, @PathVariable String id) {
        return OrderView.forStaff(orders.arriveAtStore(id, rider.getSubject()));
    }

    @PostMapping("/orders/{id}/pickup")
    OrderView pickUp(@AuthenticationPrincipal Jwt rider, @PathVariable String id) {
        return OrderView.forStaff(orders.pickUp(id, rider.getSubject()));
    }

    @PostMapping("/orders/{id}/deliver")
    OrderView deliver(@AuthenticationPrincipal Jwt rider, @PathVariable String id, @Valid @RequestBody DeliverInput in) {
        return OrderView.forStaff(orders.deliver(id, rider.getSubject(), in.code()));
    }
}
