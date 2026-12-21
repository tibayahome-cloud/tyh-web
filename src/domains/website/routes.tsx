
import { Navigate, RouteObject } from "react-router-dom";
import { useAuth } from "../../shared/hooks/useAuth";
import { areaForRoles } from "../../shared/utils/portalMemory";
import { WebsiteLayout } from "./components/WebsiteLayout";
import { isNativePlatform } from "../../shared/libs/capacitor";
import { lazyWithRetry } from "../../shared/utils/lazyWithRetry";

// Lazy load pages
const Home = lazyWithRetry(() => import("./pages/Home").then((module) => ({ default: module.Home })));
const BookTelemedicine = lazyWithRetry(() =>
    import("./pages/BookTelemedicine").then((module) => ({ default: module.BookTelemedicine }))
);
const FindSpecialist = lazyWithRetry(() =>
    import("./pages/FindSpecialist").then((module) => ({ default: module.FindSpecialist }))
);
const BookHomeCare = lazyWithRetry(() => import("./pages/BookHomeCare").then((module) => ({ default: module.BookHomeCare })));
// Legal & Extra
const Privacy = lazyWithRetry(() => import("./pages/legal/SimplePages").then((module) => ({ default: module.Privacy })));
const Terms = lazyWithRetry(() => import("./pages/legal/SimplePages").then((module) => ({ default: module.Terms })));
const FacilityShortLink = lazyWithRetry(() =>
    import("./pages/FacilityShortLink").then((module) => ({ default: module.FacilityShortLink }))
);
const FacilityPage = lazyWithRetry(() => import("./pages/FacilityPage").then((module) => ({ default: module.FacilityPage })));
const JoinByLink = lazyWithRetry(() => import("./pages/JoinByLink").then((module) => ({ default: module.JoinByLink })));

// In the Android app the website's front page is never shown: a client who is already signed in lands on Home, a provider on
// theirs, and everyone else (including administrators, who sign in elsewhere) on the sign-in page. It used to send everyone
// to the sign-in page, which bounced signed-in clients on to Home a moment later.
export const NativeRedirect = () => {
    const { isAuthenticated, roles } = useAuth();
    if (isNativePlatform()) {
        const area = isAuthenticated ? areaForRoles(roles) : null;
        const target = area === "client" ? "/app/home" : area === "provider" ? "/pro/home" : "/login";
        return <Navigate to={target} replace />;
    }
    return <Home />;
};

export const websiteRoutes: RouteObject[] = [
    {
        element: <WebsiteLayout />,
        children: [
            {
                index: true,
                element: <NativeRedirect />,
            },
            {
                // Booking a remote consultation needs no account to start: the booking asks for details after the time.
                path: "book/telemedicine",
                element: <BookTelemedicine />,
            },
            {
                // Pick the kind of specialist first, then book it.
                path: "find-a-specialist",
                element: <FindSpecialist />,
            },
            {
                // Asking for a home visit needs no account either: a texted code checks the phone number.
                path: "book/home-care",
                element: <BookHomeCare />,
            },
            {
                path: "privacy",
                element: <Privacy />,
            },
            {
                path: "terms",
                element: <Terms />,
            },
            {
                // A facility's own page, opened from its link or QR code: book a video consultation with that facility.
                path: "f/:slug",
                element: <FacilityPage />,
            },
            {
                // Where a facility's QR code points: a permanent short code that opens the facility's current page.
                path: "q/:code",
                element: <FacilityShortLink />,
            },
            {
                // The link in the SMS of a patient booked over the phone: joins the consultation without signing in.
                path: "j/:token",
                element: <JoinByLink />,
            },
        ],
    },
];
