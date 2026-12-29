import Foundation

enum APIError: LocalizedError {
    case badURL
    case unauthorized
    case server(String)
    case transport(String)

    var errorDescription: String? {
        switch self {
        case .badURL: return "Invalid server address."
        case .unauthorized: return "The server rejected the token."
        case .server(let msg): return msg
        case .transport(let msg): return "Can't reach the server: \(msg)"
        }
    }
}

struct APIClient {
    let baseURL: URL
    let token: String

    private func request<T: Decodable>(
        _ path: String,
        method: String = "GET",
        query: [URLQueryItem] = [],
        body: Data? = nil,
        timeout: TimeInterval = 15
    ) async throws -> T {
        var comps = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)
        comps?.queryItems = query.isEmpty ? nil : query
        guard let url = comps?.url else { throw APIError.badURL }

        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body = body {
            req.httpBody = body
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: req)
        } catch {
            throw APIError.transport(error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.server("Invalid response from the server.")
        }
        if http.statusCode == 401 { throw APIError.unauthorized }
        guard (200..<300).contains(http.statusCode) else {
            let message = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error
            throw APIError.server(message ?? "HTTP error \(http.statusCode)")
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.server("Unexpected response from the server.")
        }
    }

    func status() async throws -> ServerStatus {
        try await request("api/status")
    }

    func games(refresh: Bool) async throws -> [Game] {
        let query = refresh ? [URLQueryItem(name: "refresh", value: "1")] : []
        let res: GamesResponse = try await request("api/games", query: query, timeout: 30)
        return res.games
    }

    func startIdle(appids: [Int]) async throws -> ServerStatus {
        let body = try JSONEncoder().encode(["appids": appids])
        return try await request("api/idle", method: "POST", body: body)
    }

    func stopIdle() async throws -> ServerStatus {
        try await request("api/stop", method: "POST", body: Data("{}".utf8))
    }
}
