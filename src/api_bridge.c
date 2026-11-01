#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#include "../include/package.h"
#include "../include/warehouse.h"
#include "../include/location.h"
#include "../include/knapsack.h"
#include "../include/branch_bound.h"
#include "../include/tsp.h"
#include "../include/file_handler.h"

static void print_json_start(void) {
    printf("\n__JSON_OUTPUT_START__\n");
}

static void print_json_end(void) {
    printf("\n__JSON_OUTPUT_END__\n");
}

/* Escape string for JSON */
static void print_json_escaped(const char *str) {
    putchar('"');
    while (*str) {
        if (*str == '"') printf("\\\"");
        else if (*str == '\\') printf("\\\\");
        else if (*str == '\n') printf("\\n");
        else if (*str == '\r') printf("\\r");
        else if (*str == '\t') printf("\\t");
        else putchar(*str);
        str++;
    }
    putchar('"');
}

int main(int argc, char *argv[]) {
    if (argc < 2) {
        print_json_start();
        printf("{\"success\":false,\"error\":\"No command specified\"}");
        print_json_end();
        return 1;
    }

    const char *cmd = argv[1];

    if (strcmp(cmd, "--status") == 0) {
        print_json_start();
        printf("{\"success\":true,\"engine\":\"WarehouseOptimizer C Core\",\"version\":\"1.0\",\"status\":\"ready\"}");
        print_json_end();
        return 0;
    }

    if (strcmp(cmd, "--knapsack") == 0) {
        float capacity = 15.0f;
        if (argc >= 3) {
            capacity = (float)atof(argv[2]);
        }
        if (capacity <= 0.0f) capacity = 1.0f;

        Warehouse w;
        initialize_warehouse(&w, capacity);
        load_packages(&w, "data/packages.csv");

        int selected[MAX_PACKAGES] = {0};
        float max_value = solve_knapsack(&w, selected, 0);

        float total_weight = 0.0f;
        int selected_count = 0;
        for (int i = 0; i < w.package_count; i++) {
            if (selected[i]) {
                total_weight += w.packages[i].weight;
                selected_count++;
            }
        }

        print_json_start();
        printf("{\n");
        printf("  \"success\": true,\n");
        printf("  \"algorithm\": \"0/1 Knapsack (Dynamic Programming)\",\n");
        printf("  \"capacity\": %.2f,\n", capacity);
        printf("  \"total_packages\": %d,\n", w.package_count);
        printf("  \"selected_count\": %d,\n", selected_count);
        printf("  \"total_weight\": %.2f,\n", total_weight);
        printf("  \"max_value\": %.2f,\n", max_value);
        printf("  \"packages\": [\n");
        for (int i = 0; i < w.package_count; i++) {
            printf("    {\"id\": %d, \"name\": ", w.packages[i].id);
            print_json_escaped(w.packages[i].name);
            printf(", \"weight\": %.2f, \"value\": %.2f, \"selected\": %d}%s\n",
                   w.packages[i].weight,
                   w.packages[i].value,
                   selected[i],
                   (i < w.package_count - 1) ? "," : "");
        }
        printf("  ]\n");
        printf("}");
        print_json_end();
        return 0;
    }

    if (strcmp(cmd, "--branch-bound") == 0) {
        float capacity = 15.0f;
        if (argc >= 3) {
            capacity = (float)atof(argv[2]);
        }
        if (capacity <= 0.0f) capacity = 1.0f;

        Warehouse w;
        initialize_warehouse(&w, capacity);
        load_packages(&w, "data/packages.csv");

        int selected[MAX_PACKAGES] = {0};
        float max_value = solve_branch_bound(&w, selected);

        float total_weight = 0.0f;
        int selected_count = 0;
        for (int i = 0; i < w.package_count; i++) {
            if (selected[i]) {
                total_weight += w.packages[i].weight;
                selected_count++;
            }
        }

        print_json_start();
        printf("{\n");
        printf("  \"success\": true,\n");
        printf("  \"algorithm\": \"Branch and Bound\",\n");
        printf("  \"capacity\": %.2f,\n", capacity);
        printf("  \"total_packages\": %d,\n", w.package_count);
        printf("  \"selected_count\": %d,\n", selected_count);
        printf("  \"total_weight\": %.2f,\n", total_weight);
        printf("  \"max_value\": %.2f,\n", max_value);
        printf("  \"packages\": [\n");
        for (int i = 0; i < w.package_count; i++) {
            printf("    {\"id\": %d, \"name\": ", w.packages[i].id);
            print_json_escaped(w.packages[i].name);
            printf(", \"weight\": %.2f, \"value\": %.2f, \"selected\": %d}%s\n",
                   w.packages[i].weight,
                   w.packages[i].value,
                   selected[i],
                   (i < w.package_count - 1) ? "," : "");
        }
        printf("  ]\n");
        printf("}");
        print_json_end();
        return 0;
    }

    if (strcmp(cmd, "--compare") == 0) {
        float capacity = 15.0f;
        if (argc >= 3) {
            capacity = (float)atof(argv[2]);
        }
        if (capacity <= 0.0f) capacity = 1.0f;

        Warehouse w;
        initialize_warehouse(&w, capacity);
        load_packages(&w, "data/packages.csv");

        int dp_selected[MAX_PACKAGES] = {0};
        int bb_selected[MAX_PACKAGES] = {0};

        float dp_value = solve_knapsack(&w, dp_selected, 0);
        float bb_value = solve_branch_bound(&w, bb_selected);

        float dp_weight = 0.0f, bb_weight = 0.0f;
        int dp_count = 0, bb_count = 0;
        for (int i = 0; i < w.package_count; i++) {
            if (dp_selected[i]) {
                dp_weight += w.packages[i].weight;
                dp_count++;
            }
            if (bb_selected[i]) {
                bb_weight += w.packages[i].weight;
                bb_count++;
            }
        }

        print_json_start();
        printf("{\n");
        printf("  \"success\": true,\n");
        printf("  \"capacity\": %.2f,\n", capacity);
        printf("  \"total_packages\": %d,\n", w.package_count);
        printf("  \"dp_value\": %.2f,\n", dp_value);
        printf("  \"bb_value\": %.2f,\n", bb_value);
        printf("  \"matches\": %s,\n", (fabsf(dp_value - bb_value) < 0.01f) ? "true" : "false");
        printf("  \"dp_weight\": %.2f,\n", dp_weight);
        printf("  \"bb_weight\": %.2f,\n", bb_weight);
        printf("  \"dp_count\": %d,\n", dp_count);
        printf("  \"bb_count\": %d\n", bb_count);
        printf("}");
        print_json_end();
        return 0;
    }

    if (strcmp(cmd, "--tsp") == 0) {
        Location locations[MAX_LOCATIONS];
        int loc_count = load_locations(locations, MAX_LOCATIONS, "data/locations.csv");

        /* If no locations loaded, create fallback */
        if (loc_count < 2) {
            locations[0] = create_location(0, "Warehouse");
            locations[1] = create_location(1, "Location A");
            loc_count = 2;
        }

        /* Default or argument-provided matrix */
        int distances[MAX_LOCATIONS][MAX_LOCATIONS];
        memset(distances, 0, sizeof(distances));

        int n = loc_count;
        if (argc >= 3) {
            int arg_n = atoi(argv[2]);
            if (arg_n >= 2 && arg_n <= loc_count && arg_n <= MAX_LOCATIONS) {
                n = arg_n;
            }
        }

        /* Parse distance values if passed as flat array: argv[3... 3 + n*n - 1] */
        if (argc >= 3 + n * n) {
            int idx = 3;
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    distances[i][j] = atoi(argv[idx++]);
                }
            }
        } else {
            /* Default realistic sample distances between loaded locations */
            int sample[6][6] = {
                {0, 25, 40, 15, 30, 50},
                {25, 0, 35, 20, 45, 60},
                {40, 35, 0, 30, 25, 45},
                {15, 20, 30, 0, 35, 55},
                {30, 45, 25, 35, 0, 20},
                {50, 60, 45, 55, 20, 0}
            };
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    if (i < 6 && j < 6) {
                        distances[i][j] = sample[i][j];
                    } else {
                        distances[i][j] = (i == j) ? 0 : abs(i - j) * 15;
                    }
                }
            }
        }

        int route[MAX_LOCATIONS + 1];
        int min_dist = solve_tsp(distances, n, route);

        print_json_start();
        printf("{\n");
        printf("  \"success\": true,\n");
        printf("  \"algorithm\": \"Travelling Salesman Problem (Brute Force in C)\",\n");
        printf("  \"location_count\": %d,\n", n);
        printf("  \"min_distance\": %d,\n", min_dist);
        printf("  \"locations\": [\n");
        for (int i = 0; i < n; i++) {
            printf("    {\"id\": %d, \"name\": ", locations[i].id);
            print_json_escaped(locations[i].name);
            printf("}%s\n", (i < n - 1) ? "," : "");
        }
        printf("  ],\n");
        printf("  \"matrix\": [\n");
        for (int i = 0; i < n; i++) {
            printf("    [");
            for (int j = 0; j < n; j++) {
                printf("%d%s", distances[i][j], (j < n - 1) ? ", " : "");
            }
            printf("]%s\n", (i < n - 1) ? "," : "");
        }
        printf("  ],\n");
        printf("  \"route\": [");
        for (int i = 0; i <= n; i++) {
            printf("%d%s", route[i], (i < n) ? ", " : "");
        }
        printf("],\n");
        printf("  \"route_names\": [\n");
        for (int i = 0; i <= n; i++) {
            printf("    ");
            print_json_escaped(locations[route[i]].name);
            printf("%s\n", (i < n) ? "," : "");
        }
        printf("  ]\n");
        printf("}");
        print_json_end();
        return 0;
    }

    print_json_start();
    printf("{\"success\":false,\"error\":\"Unknown command\"}");
    print_json_end();
    return 1;
}
