package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.Period;
import com.jhatpat.commerce.order.Order.PaymentMethod;
import com.jhatpat.commerce.order.PricingService.Cart;
import com.jhatpat.commerce.payment.PaymentGateway;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce")
class OrderController {
    private final OrderService orders;
    private final PricingService pricing;
    private final PaymentGateway gateway;
    private final RouteService routes;

    OrderController(OrderService orders, PricingService pricing, PaymentGateway gateway, RouteService routes) {
        this.routes = routes;
        this.orders = orders;
        this.pricing = pricing;
        this.gateway = gateway;
    }

    record AddressInput(
            @NotBlank @Size(max = 20) String label,
            @NotBlank @Size(max = 120) String line1,
            @NotBlank @Size(max = 160) String line2,
            @Size(max = 120) String landmark,
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double lat,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double lng) {}

    record OrderInput(
            @NotNull @Valid Cart cart,
            @NotNull @Valid AddressInput address,
            @NotNull PaymentMethod paymentMethod,
            @NotNull Long expectedTotal) {}

    @PostMapping("/quotes")
    PricingService.Quote quote(@Valid @RequestBody Cart cart) {
        return pricing.quote(cart);
    }

    @PostMapping("/orders")
    @ResponseStatus(HttpStatus.CREATED)
    OrderView place(
            @AuthenticationPrincipal Jwt user,
            @RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody OrderInput in) {
        if (key.length() < 8 || key.length() > 64) {
            throw ApiException.badRequest("BAD_KEY", "The Idempotency-Key must have 8 to 64 characters.");
        }
        var a = in.address();
        var address = new Order.Address(a.label(), a.line1(), a.line2(), a.landmark(), a.lat(), a.lng());
        var order = orders.place(actor(user), key,
                new OrderService.NewOrder(in.cart(), address, in.paymentMethod(), in.expectedTotal()));
        return OrderView.forCustomer(order, gateway);
    }

    @GetMapping("/orders")
    List<OrderView> mine(
            @AuthenticationPrincipal Jwt user,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(defaultValue = "0") int page) {
        if (q.length() > 80) throw ApiException.badRequest("BAD_SEARCH", "That search is too long.");
        return orders.forCustomer(user.getSubject(), q, new Period(from, to), Math.clamp(page, 0, 1000), 20).stream()
                .map(o -> OrderView.forCustomer(o, gateway))
                .toList();
    }

    @GetMapping("/orders/{id}")
    OrderView one(@AuthenticationPrincipal Jwt user, @PathVariable String id) {
        return OrderView.forCustomer(orders.getFor(id, user.getSubject()), gateway);
    }

    @GetMapping("/orders/{id}/route")
    Route route(
            @AuthenticationPrincipal Jwt user, @PathVariable String id, @RequestParam(defaultValue = "DELIVERY") Route.Leg leg) {
        return routes.forOrder(id, user.getSubject(), leg);
    }

    @PostMapping("/orders/{id}/cancel")
    OrderView cancel(@AuthenticationPrincipal Jwt user, @PathVariable String id) {
        orders.getFor(id, user.getSubject());
        return OrderView.forCustomer(
                orders.cancel(id, "Cancelled by you.", OrderStatus.CUSTOMER_CAN_CANCEL), gateway);
    }

    static OrderService.Actor actor(Jwt user) {
        return new OrderService.Actor(user.getSubject(), user.getClaimAsString("name"), user.getClaimAsString("phone"));
    }
}
