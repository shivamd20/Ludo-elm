module Board exposing (Config, Moment(..), Msg(..), Position, idle, view)

{-| The 3D board, drawn by the <ludo-board> element in client/board/element.ts.
-}

import Family exposing (Face(..))
import Game exposing (Color(..), Event)
import Html exposing (Html)
import Html.Attributes
import Html.Events
import Json.Decode as D
import Json.Encode as E
import Session exposing (Session)


type alias Position =
    { seq : Int
    , events : List Event
    , colors : List Color
    , pawns : List (List Int)
    , turn : Int
    , dice : Int
    , playing : Bool
    }


type alias Config =
    { key : String
    , positions : List Position
    , view : Maybe Color
    , seat : Int
    , roll : Bool
    , options : List { pawn : Int, to : Int, captures : Bool, label : Int }
    , dolls : List { face : Face, look : String }
    , speed : Float
    , showcase : Bool
    }


type Msg
    = Settled Int
    | TappedPawn Int
    | TappedDie
    | Happened Moment


{-| Reported at the instant it happens on the board.
-}
type Moment
    = Landed Int Int
    | Stuck Int
    | ThreeSixes Int
    | CameOut Int
    | Took Int Int
    | GotHome Int
    | Placed Int Int


{-| A decorative board for the menus.
-}
idle : Config
idle =
    { key = "showcase"
    , positions =
        [ { seq = 0
          , events = []
          , colors = [ Red, Green, Yellow, Blue ]
          , pawns = [ [ -1, 8, 23, 56 ], [ -1, -1, 30, 4 ], [ 56, 12, -1, 53 ], [ 0, -1, 17, 41 ] ]
          , turn = 2
          , dice = 6
          , playing = True
          }
        ]
    , view = Nothing
    , seat = -1
    , roll = False
    , options = []
    , dolls = [ Dadaji, Nani, Chacha, Bua ] |> List.map2 (\look face -> { face = face, look = look }) [ "haathi", "gumbad", "mukut", "classic" ]
    , speed = 1
    , showcase = True
    }


view : Session -> Config -> Html Msg
view session config =
    Html.node "ludo-board"
        [ Html.Attributes.property "muted" (E.bool session.muted)
        , Html.Attributes.property "board" (encode session config)
        , Html.Events.on "settled" (D.map Settled (D.field "detail" D.int))
        , Html.Events.on "pawn" (D.map TappedPawn (D.field "detail" D.int))
        , Html.Events.on "roll" (D.succeed TappedDie)
        , Html.Events.on "moment" (D.map Happened (D.field "detail" momentDecoder))
        ]
        []


momentDecoder : D.Decoder Moment
momentDecoder =
    let
        seat =
            D.field "seat" D.int
    in
    D.field "kind" D.string
        |> D.andThen
            (\kind ->
                case kind of
                    "rolled" ->
                        D.map2 Landed seat (D.field "value" D.int)

                    "stuck" ->
                        D.map Stuck seat

                    "three" ->
                        D.map ThreeSixes seat

                    "out" ->
                        D.map CameOut seat

                    "capture" ->
                        D.map2 Took seat (D.field "other" D.int)

                    "home" ->
                        D.map GotHome seat

                    "finish" ->
                        D.map2 Placed seat (D.field "place" D.int)

                    _ ->
                        D.fail kind
            )


encode : Session -> Config -> E.Value
encode session c =
    E.object
        [ ( "key", E.string c.key )
        , ( "positions", E.list encodePosition c.positions )
        , ( "view", c.view |> Maybe.map (Game.colorName >> E.string) |> Maybe.withDefault E.null )
        , ( "seat", E.int c.seat )
        , ( "actions", E.object [ ( "roll", E.bool c.roll ), ( "options", E.list encodeOption c.options ) ] )
        , ( "dolls", E.list (\d -> E.object [ ( "face", E.string (Family.id d.face) ), ( "look", E.string d.look ) ]) c.dolls )
        , ( "die", E.string session.die )
        , ( "hall", E.string session.hall )
        , ( "speed", E.float c.speed )
        , ( "showcase", E.bool c.showcase )
        ]


encodeOption : { pawn : Int, to : Int, captures : Bool, label : Int } -> E.Value
encodeOption o =
    E.object
        [ ( "pawn", E.int o.pawn )
        , ( "to", E.int o.to )
        , ( "captures", E.bool o.captures )
        , ( "label", E.int o.label )
        ]


encodePosition : Position -> E.Value
encodePosition p =
    E.object
        [ ( "seq", E.int p.seq )
        , ( "events", E.list Game.encodeEvent p.events )
        , ( "colors", E.list (Game.colorName >> E.string) p.colors )
        , ( "pawns", E.list (E.list E.int) p.pawns )
        , ( "turn", E.int p.turn )
        , ( "dice", E.int p.dice )
        , ( "playing", E.bool p.playing )
        ]
