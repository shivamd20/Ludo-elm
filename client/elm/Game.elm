module Game exposing
    ( Color(..)
    , Corner(..)
    , Event(..)
    , Option
    , Phase(..)
    , Room
    , Seat
    , Status(..)
    , colorClass
    , colorDecoder
    , colorName
    , corner
    , encodeEvent
    , eventDecoder
    , home
    , nameOf
    , opening
    , pawnsHome
    , roomDecoder
    , yard
    )

{-| What the server tells us about a game. Rules live on the server; see shared/engine.ts.
-}

import Family exposing (Face)
import Json.Decode as D exposing (Decoder)
import Json.Encode as E
import Words exposing (Lang)


type Color
    = Red
    | Green
    | Yellow
    | Blue


type Status
    = Lobby
    | Playing
    | Done


type Phase
    = ToRoll
    | ToMove
    | Over


type Event
    = Rolled Int Int
    | Moved { seat : Int, pawn : Int, from : Int, to : Int, captured : List ( Int, Int ) }
    | LostTurn Int String
    | Finished Int Int


type alias Seat =
    { name : String
    , color : Maybe Color
    , online : Bool
    , bot : Bool
    , place : Int
    , captures : Int
    , face : Face
    , look : String
    , computer : Bool
    }


type alias Option =
    { pawn : Int, from : Int, to : Int, hits : List Int, safe : Bool }


type alias Room =
    { code : String
    , status : Status
    , abandoned : Bool
    , solo : Bool
    , size : Int
    , each : Int
    , you : Maybe Int
    , host : Bool
    , seats : List Seat
    , pawns : List (List Int)
    , turn : Int
    , phase : Phase
    , dice : Int
    , options : List Option
    , left : Int
    , seq : Int
    , events : List Event
    , rematch : Maybe String
    }


yard : Int
yard =
    -1


home : Int
home =
    56


{-| Where one player's pawns start. In a short game the first is already out; see startingPawns in shared/engine.ts.
-}
opening : Int -> List Int
opening each =
    if each == 2 then
        [ 0, yard ]

    else
        List.repeat each yard


pawnsHome : List Int -> Int
pawnsHome =
    List.filter ((==) home) >> List.length


colorName : Color -> String
colorName color =
    case color of
        Red ->
            "red"

        Green ->
            "green"

        Yellow ->
            "yellow"

        Blue ->
            "blue"


colorClass : Maybe Color -> String
colorClass =
    Maybe.map (\c -> "is-" ++ colorName c) >> Maybe.withDefault "is-plain"


{-| Relatives are named in the player's language, people as they named themselves.
-}
nameOf : Lang -> { a | name : String, face : Face, computer : Bool } -> String
nameOf lang seat =
    if seat.computer then
        Family.name lang seat.face

    else
        seat.name


{-| Where a seat is on screen. The player's own yard is always at the near left.
-}
type Corner
    = NearLeft
    | FarLeft
    | FarRight
    | NearRight


corner : Maybe Color -> Color -> Corner
corner viewer color =
    let
        order c =
            case c of
                Red ->
                    0

                Green ->
                    1

                Yellow ->
                    2

                Blue ->
                    3
    in
    case modBy 4 (order color - order (Maybe.withDefault Blue viewer)) of
        0 ->
            NearLeft

        1 ->
            FarLeft

        2 ->
            FarRight

        _ ->
            NearRight



-- JSON


andMap : Decoder a -> Decoder (a -> b) -> Decoder b
andMap =
    D.map2 (|>)


enum : List ( String, a ) -> Decoder a
enum options =
    D.string
        |> D.andThen
            (\text ->
                case List.filter (\( name, _ ) -> name == text) options of
                    ( _, value ) :: _ ->
                        D.succeed value

                    [] ->
                        D.fail ("unexpected value " ++ text)
            )


colorDecoder : Decoder Color
colorDecoder =
    enum [ ( "red", Red ), ( "green", Green ), ( "yellow", Yellow ), ( "blue", Blue ) ]


seatDecoder : Decoder Seat
seatDecoder =
    D.succeed Seat
        |> andMap (D.field "name" D.string)
        |> andMap (D.field "color" (D.nullable colorDecoder))
        |> andMap (D.oneOf [ D.field "online" D.bool, D.succeed True ])
        |> andMap (D.field "bot" D.bool)
        |> andMap (D.field "place" D.int)
        |> andMap (D.field "captures" D.int)
        |> andMap (D.field "face" Family.decoder)
        |> andMap (D.field "look" D.string)
        |> andMap (D.field "computer" D.bool)


optionDecoder : Decoder Option
optionDecoder =
    D.map5 Option
        (D.field "pawn" D.int)
        (D.field "from" D.int)
        (D.field "to" D.int)
        (D.field "hits" (D.list (D.index 0 D.int)))
        (D.field "safe" D.bool)


roomDecoder : Decoder Room
roomDecoder =
    D.succeed Room
        |> andMap (D.field "code" D.string)
        |> andMap (D.field "status" (enum [ ( "lobby", Lobby ), ( "playing", Playing ), ( "done", Done ) ]))
        |> andMap (D.field "abandoned" D.bool)
        |> andMap (D.field "kind" (D.map ((==) "solo") D.string))
        |> andMap (D.field "size" D.int)
        |> andMap (D.field "each" D.int)
        |> andMap (D.field "you" (D.nullable D.int))
        |> andMap (D.field "host" D.bool)
        |> andMap (D.field "seats" (D.list seatDecoder))
        |> andMap (D.field "pawns" (D.list (D.list D.int)))
        |> andMap (D.field "turn" D.int)
        |> andMap (D.field "phase" (enum [ ( "roll", ToRoll ), ( "move", ToMove ), ( "over", Over ) ]))
        |> andMap (D.field "dice" D.int)
        |> andMap (D.field "options" (D.list optionDecoder))
        |> andMap (D.field "left" D.int)
        |> andMap (D.field "seq" D.int)
        |> andMap (D.field "events" (D.list eventDecoder))
        |> andMap (D.field "rematch" (D.nullable D.string))


eventDecoder : Decoder Event
eventDecoder =
    D.index 0 D.string
        |> D.andThen
            (\tag ->
                case tag of
                    "r" ->
                        D.map2 Rolled (D.index 1 D.int) (D.index 2 D.int)

                    "m" ->
                        D.map5
                            (\seat pawn from to captured ->
                                Moved { seat = seat, pawn = pawn, from = from, to = to, captured = captured }
                            )
                            (D.index 1 D.int)
                            (D.index 2 D.int)
                            (D.index 3 D.int)
                            (D.index 4 D.int)
                            (D.index 5 (D.list (D.map2 Tuple.pair (D.index 0 D.int) (D.index 1 D.int))))

                    "s" ->
                        D.map2 LostTurn (D.index 1 D.int) (D.index 2 D.string)

                    "f" ->
                        D.map2 Finished (D.index 1 D.int) (D.index 2 D.int)

                    _ ->
                        D.fail ("unknown event " ++ tag)
            )


encodeEvent : Event -> E.Value
encodeEvent event =
    E.list identity
        (case event of
            Rolled seat value ->
                [ E.string "r", E.int seat, E.int value ]

            Moved m ->
                [ E.string "m"
                , E.int m.seat
                , E.int m.pawn
                , E.int m.from
                , E.int m.to
                , E.list (\( s, p ) -> E.list E.int [ s, p ]) m.captured
                ]

            LostTurn seat reason ->
                [ E.string "s", E.int seat, E.string reason ]

            Finished seat place ->
                [ E.string "f", E.int seat, E.int place ]
        )
