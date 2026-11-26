#define _GNU_SOURCE
#include <stddef.h>
#include <sys/types.h>
#include <sys/socket.h>
#include <netdb.h>
#include <dlfcn.h>

int getaddrinfo(const char *node, const char *service,
                const struct addrinfo *hints,
                struct addrinfo **res) {
    static int (*real_getaddrinfo)(const char *, const char *,
                                   const struct addrinfo *,
                                   struct addrinfo **) = NULL;
    if (!real_getaddrinfo) {
        real_getaddrinfo = dlsym(RTLD_NEXT, "getaddrinfo");
    }
    struct addrinfo modified_hints;
    if (hints) {
        modified_hints = *hints;
    } else {
        modified_hints.ai_flags = 0;
        modified_hints.ai_socktype = 0;
        modified_hints.ai_protocol = 0;
    }
    modified_hints.ai_family = AF_INET;
    return real_getaddrinfo(node, service, &modified_hints, res);
}
